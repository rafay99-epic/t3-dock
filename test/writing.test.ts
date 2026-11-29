import assert from "node:assert/strict";
import { test } from "node:test";
import type { ServerConfigStreamEvent, ServerProvider } from "@t3tools/contracts";
import { applyServerConfigEvent, catalogDefault, catalogOptions, catalogSkills, emptyCatalog, launchModel, modelRef, modelSelection, planModelSwitch } from "../src/model/models.ts";
import { delivery, launchInput, messageDispatch, secretAnswer, titleFrom } from "../src/t3/commands.ts";
import { uploadRequest } from "../src/t3/attachments.ts";
import { findTrigger, imageProblem, keyAction, matchItems, replaceTrigger } from "../webview/components/composer/logic.ts";

const effort = (ids: string[], def: string) => ({ optionDescriptors: [{ id: "effort", label: "Effort", type: "select", options: ids.map((id) => ({ id, label: id, ...(id === def ? { isDefault: true } : {}) })) }] });
const model = (slug: string, name: string, fields: Record<string, unknown> = {}) => ({ slug, name, isCustom: false, capabilities: effort(["low", "medium", "high", "xhigh"], "medium"), ...fields });
const provider = (instanceId: string, driver: string, models: unknown[], fields: Record<string, unknown> = {}) =>
  ({ instanceId, driver, enabled: true, installed: true, models, skills: [], ...fields }) as unknown as ServerProvider;

const claude = provider("claudeAgent", "claudeAgent", [model("claude-opus-5-5", "Claude Opus 5.5", { isDefault: true }), model("claude-fable-5-2", "Claude Fable 5.2"), model("claude-3", "Old", { isLegacy: true })], {
  skills: [
    { name: "council", path: "/s/council", enabled: true },
    { name: "agent-only", path: "/s/a", enabled: true, userInvocable: false },
    { name: "off", path: "/s/o", enabled: false },
  ],
});
const codex = provider("codex", "codex", [model("gpt-6-astra", "GPT-6-Astra", { capabilities: { optionDescriptors: [{ id: "reasoningEffort", label: "Reasoning", type: "select", options: [{ id: "low", label: "Low" }, { id: "high", label: "High" }] }] } })], {
  skills: [{ name: "council", path: "/s/council2", enabled: true }],
});
const disabled = provider("off", "opencode", [model("x", "X")], { enabled: false });
const providers = [claude, codex, disabled];

test("catalog: usable providers only, no legacy models, efforts from the effort control", () => {
  const options = catalogOptions(providers);
  assert.deepEqual(
    options.map((o) => `${o.instanceId}/${o.model}`),
    ["claudeAgent/claude-opus-5-5", "claudeAgent/claude-fable-5-2", "codex/gpt-6-astra"],
  );
  assert.deepEqual(options[0]?.efforts, ["low", "medium", "high", "xhigh"]);
  assert.equal(options[0]?.effort, "medium");
  assert.equal(options[0]?.providerLabel, "Claude");
  assert.deepEqual(options[2]?.efforts, ["low", "high"]);
  assert.equal(options[2]?.effort, null);
});

test("skills: enabled, user-invocable, deduped by name", () => {
  assert.deepEqual(catalogSkills(providers), ["council"]);
});

test("model selection carries effort as the model's own option id; unknown efforts are dropped", () => {
  assert.deepEqual(modelSelection(providers, { instanceId: "claudeAgent", model: "claude-fable-5-2", effort: "high" }), {
    instanceId: "claudeAgent",
    model: "claude-fable-5-2",
    options: [{ id: "effort", value: "high" }],
  });
  assert.deepEqual(modelSelection(providers, { instanceId: "codex", model: "gpt-6-astra", effort: "high" }).options, [{ id: "reasoningEffort", value: "high" }]);
  assert.equal(modelSelection(providers, { instanceId: "codex", model: "gpt-6-astra", effort: "ultra" }).options, undefined);
  assert.equal(modelSelection(providers, { instanceId: "claudeAgent", model: "claude-opus-5-5", effort: null }).options, undefined);
});

test("switching models: Opus 5.5 to Fable on the same instance sets the model; another instance switches provider", () => {
  const opus = modelSelection(providers, { instanceId: "claudeAgent", model: "claude-opus-5-5", effort: null });
  const fable = modelSelection(providers, { instanceId: "claudeAgent", model: "claude-fable-5-2", effort: null });
  const opusHigh = modelSelection(providers, { instanceId: "claudeAgent", model: "claude-opus-5-5", effort: "high" });
  const gpt = modelSelection(providers, { instanceId: "codex", model: "gpt-6-astra", effort: null });
  assert.equal(planModelSwitch(opus, fable), "thread.model-selection.set");
  assert.equal(planModelSwitch(opus, opusHigh), "thread.model-selection.set");
  assert.equal(planModelSwitch(opus, gpt), "provider.switch");
  assert.equal(planModelSwitch(opusHigh, opusHigh), "none");
  assert.equal(planModelSwitch(opus, { ...opus, instanceId: gpt.instanceId }), "provider.switch");
});

test("model refs and new-thread model: pick, then project default, server default, catalog default", () => {
  const fable = modelSelection(providers, { instanceId: "claudeAgent", model: "claude-fable-5-2", effort: "high" });
  assert.deepEqual(modelRef(providers, fable), { instanceId: "claudeAgent", model: "claude-fable-5-2", label: "Claude Fable 5.2", provider: "claudeAgent", effort: "high" });
  assert.equal(modelRef(providers, { ...fable, instanceId: codex.instanceId, model: "gone" }).label, "gone");
  assert.deepEqual(catalogDefault(providers), { instanceId: "claudeAgent", model: "claude-opus-5-5" });
  const gpt = modelSelection(providers, { instanceId: "codex", model: "gpt-6-astra", effort: null });
  assert.equal(launchModel(providers, { instanceId: "claudeAgent", model: "claude-fable-5-2", effort: null }, gpt, null)?.model, "claude-fable-5-2");
  assert.equal(launchModel(providers, null, gpt, fable)?.model, "gpt-6-astra");
  assert.equal(launchModel(providers, null, null, fable)?.model, "claude-fable-5-2");
  assert.equal(launchModel(providers, null, null, null)?.model, "claude-opus-5-5");
  assert.equal(launchModel([], null, null, null), null);
});

test("server config events update the catalog; others leave it alone", () => {
  const snapshot = {
    version: 1,
    type: "snapshot",
    config: { providers: [claude], environment: { environmentId: "env-1" }, settings: { defaultModelSelection: null, defaultRuntimeMode: "auto" } },
  } as unknown as ServerConfigStreamEvent;
  const a = applyServerConfigEvent(emptyCatalog, snapshot);
  assert.equal(a.environmentId, "env-1");
  assert.equal(a.defaultRuntimeMode, "auto");
  assert.equal(a.providers.length, 1);
  const b = applyServerConfigEvent(a, { version: 1, type: "providerStatuses", payload: { providers } } as unknown as ServerConfigStreamEvent);
  assert.equal(b.providers.length, 3);
  assert.equal(b.environmentId, "env-1");
  const keys = { version: 1, type: "keybindingsUpdated", payload: { keybindings: [], issues: [] } } as unknown as ServerConfigStreamEvent;
  assert.equal(applyServerConfigEvent(b, keys), b);
});

test("delivery: idle sends now, Enter while running steers, Cmd+Enter queues", () => {
  assert.deepEqual(delivery("send"), { deliveryIntent: "auto", dispatchMode: { type: "start_immediately" } });
  assert.deepEqual(delivery("steer"), { deliveryIntent: "steer", dispatchMode: { type: "start_immediately" } });
  assert.deepEqual(delivery("queue"), { dispatchMode: { type: "queue_after_active" } });
});

test("message.dispatch carries attachments, context records and the picked model", () => {
  const ids = { commandId: "cmd-1", messageId: "msg-1" } as unknown as Parameters<typeof messageDispatch>[1];
  const fable = modelSelection(providers, { instanceId: "claudeAgent", model: "claude-fable-5-2", effort: null });
  const command = messageDispatch(
    {
      threadId: "t-1",
      text: "Use $council on this",
      mode: "steer",
      images: [{ attachmentId: "img-1", name: "shot.png", mimeType: "image/png", sizeBytes: 10 }],
      contexts: [
        { kind: "thread", threadId: "t-0", title: "Fix\nimage proxy" },
        { kind: "skill", name: "posthog:signals" },
        { kind: "skill", name: "posthog:signals" },
        { kind: "mention", path: "/code/a/wrangler.toml", label: "wrangler.toml" },
        { kind: "file", attachmentId: "f-1", name: "a.ts:1-4", mimeType: "text/plain", sizeBytes: 20, label: "a.ts:1-4" },
      ],
      environmentId: "env-1",
      modelSelection: fable,
    },
    ids,
  );
  assert.equal(command.type, "message.dispatch");
  assert.equal(command.deliveryIntent, "steer");
  assert.deepEqual(command.dispatchMode, { type: "start_immediately" });
  assert.equal(command.createdBy, "user");
  assert.deepEqual(command.modelSelection, fable);
  assert.deepEqual(
    command.attachments.map((a) => `${a.type}:${a.id}`),
    ["image:img-1", "file:f-1"],
  );
  const records = command.context?.records ?? [];
  assert.deepEqual(
    records.map((r) => r.kind),
    ["thread", "skill", "mention", "file", "image"],
  );
  const [thread, skill] = records;
  assert.ok(thread && "threadId" in thread && thread.threadId === "t-0" && thread.environmentId === "env-1" && thread.label === "Fix image proxy");
  assert.equal(thread.contextId, "thread_t-0");
  assert.match(skill?.contextId ?? "", /^[a-z0-9_-]+$/i);
});

test("message.dispatch without extras has no context, and a thread chip needs the environment", () => {
  const command = messageDispatch({ threadId: "t-1", text: "hi", mode: "queue", images: [], contexts: [], environmentId: null });
  assert.equal(command.context, undefined);
  assert.equal(command.modelSelection, undefined);
  assert.equal(command.deliveryIntent, undefined);
  assert.throws(() => messageDispatch({ threadId: "t-1", text: "hi", mode: "send", images: [], contexts: [{ kind: "thread", threadId: "t-0", title: "x" }], environmentId: null }));
});

test("launch input: title from the first line, workspace strategy and modes", () => {
  const input = launchInput({
    projectId: "p-1",
    text: "Deploy to Cloudflare and fix the build warnings.\nMore detail",
    images: [],
    contexts: [],
    environmentId: "env-1",
    modelSelection: modelSelection(providers, { instanceId: "claudeAgent", model: "claude-opus-5-5", effort: "high" }),
    runtimeMode: "approval-required",
    interactionMode: "plan",
    workspace: { type: "worktree", baseRef: "main" },
  });
  assert.equal(input.title, "Deploy to Cloudflare and fix the build warnings.");
  assert.equal(input.generateTitle, true);
  assert.deepEqual(input.workspaceStrategy, { type: "worktree", baseRef: "main" });
  assert.equal(input.interactionMode, "plan");
  assert.equal(input.initialMessage?.text, "Deploy to Cloudflare and fix the build warnings.\nMore detail");
  assert.equal(titleFrom("x".repeat(100)).length, 82);
  assert.equal(titleFrom("   "), "New thread");
});

test("secret answers: decline when empty, a plain secret, or field values", () => {
  assert.deepEqual(secretAnswer("t", "item", {}, false).answer, { type: "decline" });
  assert.deepEqual(secretAnswer("t", "item", { secret: "  " }, false).answer, { type: "decline" });
  assert.deepEqual(secretAnswer("t", "item", { secret: "sk-1" }, false).answer, { type: "save", secret: "sk-1" });
  assert.deepEqual(secretAnswer("t", "item", { key: "a", id: "b" }, true).answer, { type: "save", values: { key: "a", id: "b" } });
  assert.equal(secretAnswer("t", "item", {}, true).turnItemId, "item");
});

test("uploads follow T3's limits", () => {
  const bytes = (n: number) => new Uint8Array(n);
  assert.deepEqual(uploadRequest({ kind: "image", name: "a.png", mimeType: "image/png", bytes: bytes(5) }), { type: "image", name: "a.png", mimeType: "image/png", sizeBytes: 5 });
  assert.equal(typeof uploadRequest({ kind: "image", name: "a.svg", mimeType: "image/svg+xml", bytes: bytes(5) }), "string");
  assert.equal(typeof uploadRequest({ kind: "image", name: "a.png", mimeType: "image/png", bytes: bytes(10 * 1024 * 1024 + 1) }), "string");
  assert.deepEqual(uploadRequest({ kind: "file", name: "a.ts:1-2", mimeType: "text/plain", bytes: bytes(3) }), { type: "file", name: "a.ts:1-2", mimeType: "text/plain", sizeBytes: 3 });
  assert.equal(typeof uploadRequest({ kind: "file", name: "empty", mimeType: "text/plain", bytes: bytes(0) }), "string");
});

test("panel image checks match T3's", () => {
  assert.equal(imageProblem("image/png", 100, []), null);
  assert.match(imageProblem("image/svg+xml", 100, []) ?? "", /PNG/);
  assert.match(imageProblem("image/png", 11 * 1024 * 1024, []) ?? "", /10 MB/);
  assert.match(imageProblem("image/png", 9 * 1024 * 1024, Array(9).fill(9 * 1024 * 1024)) ?? "", /80 MB/);
  assert.match(imageProblem("image/png", 1, Array(100).fill(1)) ?? "", /100/);
});

test("keys: Enter sends or steers, Cmd/Ctrl+Enter queues while running, Shift+Enter is a newline", () => {
  const key = (k: Partial<{ key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; isComposing: boolean }>) => ({ key: "Enter", shiftKey: false, metaKey: false, ctrlKey: false, isComposing: false, ...k });
  assert.equal(keyAction(key({}), false), "send");
  assert.equal(keyAction(key({}), true), "steer");
  assert.equal(keyAction(key({ metaKey: true }), true), "queue");
  assert.equal(keyAction(key({ ctrlKey: true }), true), "queue");
  assert.equal(keyAction(key({ metaKey: true }), false), "send");
  assert.equal(keyAction(key({ shiftKey: true }), true), null);
  assert.equal(keyAction(key({ isComposing: true }), false), null);
  assert.equal(keyAction(key({ key: "a" }), false), null);
});

test("@ and $ triggers at a word start; $5 is money", () => {
  assert.deepEqual(findTrigger("see @fix", 8), { sigil: "@", query: "fix", start: 4 });
  assert.deepEqual(findTrigger("$co", 3), { sigil: "$", query: "co", start: 0 });
  assert.deepEqual(findTrigger("use @", 5), { sigil: "@", query: "", start: 4 });
  assert.equal(findTrigger("costs $5", 8), null);
  assert.equal(findTrigger("mail me@x", 9), null);
  assert.equal(findTrigger("@fix it", 7), null);
  const trigger = findTrigger("Use $co now", 7);
  assert.ok(trigger);
  assert.deepEqual(replaceTrigger("Use $co now", 7, trigger, "$council "), { text: "Use $council  now", caret: 13 });
});

test("suggestions: prefix matches before substring matches", () => {
  assert.deepEqual(matchItems(["code-review", "council", "convex", "react"], "co", (s) => s), ["code-review", "council", "convex"]);
  assert.deepEqual(matchItems(["review-x", "code-review"], "rev", (s) => s), ["review-x", "code-review"]);
});

test("built payloads satisfy T3's own schemas", async () => {
  const Schema = await import("effect/Schema");
  const { OrchestrationV2Command, OrchestrationV2ThreadLaunchInput, SecretRequestAnswerInput } = await import("@t3tools/contracts");
  const contexts = [
    { kind: "thread", threadId: "t-0", title: "Old thread" },
    { kind: "skill", name: "council" },
    { kind: "mention", path: "/code/a/x.ts", label: "x.ts" },
  ] as const;
  const images = [{ attachmentId: "img-1", name: "shot.png", mimeType: "image/png", sizeBytes: 10 }];
  const selection = modelSelection(providers, { instanceId: "claudeAgent", model: "claude-fable-5-2", effort: "high" });
  for (const mode of ["send", "steer", "queue"] as const) {
    const command = messageDispatch({ threadId: "t-1", text: "hi", mode, images, contexts: [...contexts], environmentId: "env-1", modelSelection: selection });
    assert.ok(Schema.is(OrchestrationV2Command)(command), mode);
  }
  const launch = launchInput({ projectId: "p-1", text: "Go", images, contexts: [...contexts], environmentId: "env-1", modelSelection: selection, runtimeMode: "auto", interactionMode: "default", workspace: { type: "root" } });
  assert.ok(Schema.is(OrchestrationV2ThreadLaunchInput)(launch));
  const again = launchInput({ projectId: "p-1", text: "Go", images, contexts: [...contexts], environmentId: "env-1", modelSelection: selection, runtimeMode: "auto", interactionMode: "default", workspace: { type: "root" } });
  assert.ok(launch.threadId, "uploaded attachments are claimed against the launch thread id");
  assert.notEqual(launch.threadId, again.threadId);
  assert.ok(Schema.is(SecretRequestAnswerInput)(secretAnswer("t-1", "item-1", { secret: "x" }, false)));
});
