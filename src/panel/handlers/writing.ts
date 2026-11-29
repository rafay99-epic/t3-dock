// Panel intents for the writing features (the composer): send, steer, queue, new threads, models and
// modes, image uploads, editor context, queued messages, question and secret answers. Return null for
// intents this module doesn't handle. Message text and secret values are never logged.
import { execFile } from "node:child_process";
import { basename } from "node:path";
import * as Effect from "effect/Effect";
import * as Schedule from "effect/Schedule";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as vscode from "vscode";
import { PlanId, PROVIDER_SEND_TURN_MAX_INPUT_CHARS, RunId, RuntimeRequestId, ThreadId, type ModelSelection, type OrchestrationV2ThreadLaunchWorkspaceStrategy } from "@t3tools/contracts";
import { CommandRejected, describeError } from "../../errors.ts";
import { applyServerConfigEvent, catalogDefault, catalogOptions, catalogSkills, emptyCatalog, launchModel, modelRef, modelSelection, planModelSwitch, type ServerCatalog } from "../../model/models.ts";
import { answerSecretRequest, dispatch, launchInput, launchThread, messageDispatch, newCommandId, secretAnswer } from "../../t3/commands.ts";
import { discardAttachment, uploadAttachment } from "../../t3/attachments.ts";
import { Connection } from "../../t3/connection.ts";
import { Shell } from "../../t3/shell.ts";
import { Threads } from "../../t3/threads.ts";
import type { ComposerEvent, ModelRef, PanelIntent } from "../protocol.ts";
import type { PanelContext } from "../intents.ts";

type Requirements = Connection | Threads | Shell | Scope.Scope;

/** The latest server config the composer uses; every panel's feed keeps it current. */
let catalog: ServerCatalog = emptyCatalog;
/** Per thread: the model picked since its last message. The next message carries it, then it's cleared. */
const pendingModels = new Map<string, ModelSelection>();
/** Panels whose catalog feed is running. */
const feeding = new WeakSet<PanelContext["view"]>();

export function writingIntent(intent: PanelIntent, ctx: PanelContext): Effect.Effect<void, unknown, Requirements> | null {
  switch (intent.type) {
    case "watchModels":
      return watchModels(ctx);
    case "send":
      return reportResult(ctx, intent.clientId, send(intent, ctx));
    case "launch":
      return reportResult(ctx, intent.clientId, launch(intent, ctx));
    case "setModel":
      return setModel(intent.model, ctx);
    case "setRuntimeMode":
      return onThread(ctx, (threadId) => dispatch({ type: "thread.runtime-mode.set", commandId: newCommandId(), threadId, runtimeMode: intent.runtimeMode }));
    case "setInteractionMode":
      return onThread(ctx, (threadId) => dispatch({ type: "thread.interaction-mode.set", commandId: newCommandId(), threadId, interactionMode: intent.interactionMode }));
    case "uploadImage":
      // Uploads run beside other intents so typing and sending stay responsive.
      return Effect.forkScoped(uploadImage(intent, ctx)).pipe(Effect.asVoid);
    case "discardImage":
      return discardAttachment(intent.attachmentId).pipe(Effect.catch((e) => Effect.logWarning("Couldn't delete an unsent attachment", { reason: describeError(e) })));
    case "attachEditor":
      return attachEditor(ctx);
    case "editQueued":
      return onThread(ctx, (threadId) => dispatch({ type: "queued-run.edit", commandId: newCommandId(), threadId, runId: RunId.make(intent.runId), text: intent.text }));
    case "cancelQueued":
      return onThread(ctx, (threadId) => dispatch({ type: "queued-run.cancel", commandId: newCommandId(), threadId, runId: RunId.make(intent.runId) }));
    case "answerQuestion":
      return onThread(ctx, (threadId) =>
        dispatch({ type: "runtime-request.respond", commandId: newCommandId(), threadId, requestId: RuntimeRequestId.make(intent.requestId), answers: intent.answers }),
      );
    case "answerSecret":
      return answerSecret(intent.requestId, intent.values, ctx);
    case "acceptPlan":
      return onThread(ctx, (threadId) =>
        Effect.gen(function* () {
          // Like T3 web: back to default mode, then send the plan as the implementation request.
          yield* dispatch({ type: "thread.interaction-mode.set", commandId: newCommandId(), threadId, interactionMode: "default" });
          const message = messageDispatch({ threadId, text: `${PLAN_IMPLEMENTATION_PROMPT_PREFIX}${intent.markdown}`, mode: "send", images: [], contexts: [], environmentId: null });
          yield* dispatch({ ...message, sourcePlanRef: { threadId, planId: PlanId.make(intent.planId) } });
        }),
      );
    default:
      return null;
  }
}

const composerEvent = (ctx: PanelContext, event: ComposerEvent) => ctx.post({ type: "composer", event });

/** Runs a send or launch and tells the composer how it went, inline (it keeps the draft on failure). */
const reportResult = <E, R>(ctx: PanelContext, clientId: string, effect: Effect.Effect<void, E, R>) =>
  effect.pipe(
    Effect.andThen(composerEvent(ctx, { kind: "result", clientId, error: null })),
    Effect.catch((error) =>
      Effect.gen(function* () {
        yield* Effect.logWarning("Composer action failed", { reason: describeError(error) });
        yield* composerEvent(ctx, { kind: "result", clientId, error: describeError(error) });
      }),
    ),
  );

const currentThread = (ctx: PanelContext) =>
  SubscriptionRef.get(ctx.openThread).pipe(Effect.flatMap((id) => (id === null ? Effect.fail(new CommandRejected({ command: "composer", detail: "no thread is open" })) : Effect.succeed(id))));

/** T3 web's prefix for implementing a proposed plan (apps/web/src/proposedPlan.ts). */
const PLAN_IMPLEMENTATION_PROMPT_PREFIX = "PLEASE IMPLEMENT THIS PLAN:\n";

const onThread = <A, E, R>(ctx: PanelContext, f: (threadId: ThreadId) => Effect.Effect<A, E, R>) => currentThread(ctx).pipe(Effect.flatMap((id) => f(ThreadId.make(id))), Effect.asVoid);

/** The open thread's projection (already watched by the panel, so this is a read of live state). */
const projectionOf = (threadId: string) =>
  Effect.gen(function* () {
    const threads = yield* Threads;
    const state = yield* Effect.scoped(Effect.flatMap(threads.watch(threadId), SubscriptionRef.get));
    if (state.projection === null) return yield* new CommandRejected({ command: "composer", detail: "the thread is still loading" });
    return state.projection;
  });

/** Builder failures (a missing environment id, say) as typed rejections. */
const build = <A>(command: string, f: () => A) => Effect.try({ try: f, catch: (e) => new CommandRejected({ command, detail: describeError(e) }) });

// ---------------------------------------------------------------------------------------------------
// The model catalog

/** Posts the catalog and new-thread defaults to one panel. */
const postCatalog = (ctx: PanelContext) =>
  Effect.gen(function* () {
    const shell = yield* SubscriptionRef.get((yield* Shell).state);
    const projectModels: Record<string, ModelRef> = {};
    for (const project of shell.projects.values()) if (project.defaultModelSelection) projectModels[project.id] = modelRef(catalog.providers, project.defaultModelSelection);
    const fallback = catalog.defaultModel ?? catalogDefault(catalog.providers);
    yield* ctx.post({ type: "models", options: catalogOptions(catalog.providers), skills: catalogSkills(catalog.providers) });
    yield* composerEvent(ctx, { kind: "defaults", model: fallback ? modelRef(catalog.providers, fallback) : null, projectModels, runtimeMode: catalog.defaultRuntimeMode });
  });

/**
 * Keeps one panel's catalog current: subscribeServerConfig sends the config (server.getConfig's snapshot)
 * on every new socket, then provider and settings changes. Runs for the panel's life.
 */
const watchModels = (ctx: PanelContext) =>
  Effect.gen(function* () {
    if (feeding.has(ctx.view)) return yield* postCatalog(ctx);
    feeding.add(ctx.view);
    const connection = yield* Connection;
    if (catalog.providers.length > 0) yield* postCatalog(ctx);
    yield* connection.stream((rpc) => rpc.subscribeServerConfig({})).pipe(
      Stream.runForEach((event) =>
        Effect.gen(function* () {
          const next = applyServerConfigEvent(catalog, event);
          if (next === catalog) return;
          catalog = next;
          yield* Effect.logDebug("Model catalog updated", { providers: next.providers.length });
          yield* postCatalog(ctx);
        }),
      ),
      Effect.tapError((error) => Effect.logWarning("Server config feed restarted", { reason: describeError(error) })),
      Effect.retry(Schedule.spaced("5 seconds")),
      Effect.forkScoped,
    );
  });

// ---------------------------------------------------------------------------------------------------
// Sending

type SendIntent = Extract<PanelIntent, { type: "send" }>;
type LaunchIntent = Extract<PanelIntent, { type: "launch" }>;

function checkText(text: string, hasContent: boolean) {
  if (text.trim().length === 0 && !hasContent) return Effect.fail(new CommandRejected({ command: "message", detail: "the message is empty" }));
  if (text.length > PROVIDER_SEND_TURN_MAX_INPUT_CHARS) return Effect.fail(new CommandRejected({ command: "message", detail: "the message is over 120,000 characters" }));
  return Effect.void;
}

const send = (intent: SendIntent, ctx: PanelContext) =>
  Effect.gen(function* () {
    const threadId = yield* currentThread(ctx);
    yield* checkText(intent.text, intent.images.length > 0 || intent.contexts.length > 0);
    const pending = pendingModels.get(threadId);
    const command = yield* build("message.dispatch", () =>
      messageDispatch({ threadId, text: intent.text, mode: intent.mode, images: intent.images, contexts: intent.contexts, environmentId: catalog.environmentId, modelSelection: pending }),
    );
    yield* dispatch(command);
    if (pending) pendingModels.delete(threadId);
    yield* Effect.logInfo("Message sent", { mode: intent.mode, images: intent.images.length, contexts: intent.contexts.length });
  });

/** Runs git in a folder; fails when git does. */
const git = (cwd: string, args: readonly string[]) =>
  Effect.tryPromise(
    () => new Promise<string>((resolve, reject) => execFile("git", [...args], { cwd, timeout: 5_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout.trim())))),
  );

/** The branch new worktrees start from: origin's default branch, else the checked-out one, else main. */
const defaultBranch = (root: string) =>
  git(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).pipe(
    Effect.map((ref) => ref.replace(/^origin\//, "")),
    Effect.catch(() => git(root, ["rev-parse", "--abbrev-ref", "HEAD"])),
    Effect.map((branch) => (branch && branch !== "HEAD" ? branch : "main")),
    Effect.orElseSucceed(() => "main"),
  );

const launch = (intent: LaunchIntent, ctx: PanelContext) =>
  Effect.gen(function* () {
    const shell = yield* SubscriptionRef.get((yield* Shell).state);
    const project = shell.projects.get(intent.projectId);
    if (!project) return yield* new CommandRejected({ command: "launchThread", detail: "the project isn't on this server" });
    yield* checkText(intent.text, false);
    const selection = launchModel(catalog.providers, intent.model, project.defaultModelSelection, catalog.defaultModel);
    if (!selection) return yield* new CommandRejected({ command: "launchThread", detail: "no model is available; enable a provider in T3" });
    const workspace: OrchestrationV2ThreadLaunchWorkspaceStrategy =
      intent.workspace === "worktree" ? { type: "worktree", baseRef: yield* defaultBranch(project.workspaceRoot) } : { type: "root" };
    const input = yield* build("launchThread", () =>
      launchInput({
        projectId: project.id,
        text: intent.text,
        images: intent.images,
        contexts: intent.contexts,
        environmentId: catalog.environmentId,
        modelSelection: selection,
        runtimeMode: intent.runtimeMode ?? catalog.defaultRuntimeMode,
        interactionMode: intent.interactionMode,
        workspace,
      }),
    );
    const threadId = yield* launchThread(input);
    yield* Effect.logInfo("Thread launched", { threadId, workspace: workspace.type });
    yield* SubscriptionRef.set(ctx.openThread, threadId);
  });

/**
 * Moves the open thread to another model. Same provider instance: thread.model-selection.set. Another
 * instance: provider.switch (T3 hands the context over). Either way the next message carries the model.
 */
const setModel = (choice: Extract<PanelIntent, { type: "setModel" }>["model"], ctx: PanelContext) =>
  Effect.gen(function* () {
    const threadId = yield* currentThread(ctx);
    const projection = yield* projectionOf(threadId);
    const next = modelSelection(catalog.providers, choice);
    const plan = planModelSwitch(projection.thread.modelSelection, next);
    if (plan === "none") return;
    const id = ThreadId.make(threadId);
    yield* plan === "provider.switch"
      ? dispatch({ type: "provider.switch", commandId: newCommandId(), threadId: id, modelSelection: next })
      : dispatch({ type: "thread.model-selection.set", commandId: newCommandId(), threadId: id, modelSelection: next });
    pendingModels.set(threadId, next);
    yield* Effect.logInfo("Model changed", { plan, instanceId: next.instanceId, model: next.model });
  });

// ---------------------------------------------------------------------------------------------------
// Attachments and context

const uploadImage = (intent: Extract<PanelIntent, { type: "uploadImage" }>, ctx: PanelContext) =>
  Effect.gen(function* () {
    const bytes = Buffer.from(intent.dataBase64, "base64");
    const progress = (fraction: number) => Effect.runSync(composerEvent(ctx, { kind: "upload", localId: intent.localId, status: "uploading", progress: fraction }));
    progress(0);
    const attachmentId = yield* uploadAttachment({ kind: "image", name: intent.name, mimeType: intent.mimeType, bytes }, progress);
    yield* composerEvent(ctx, {
      kind: "upload",
      localId: intent.localId,
      status: "ready",
      image: { attachmentId, name: intent.name, mimeType: intent.mimeType, sizeBytes: bytes.byteLength },
    });
  }).pipe(
    Effect.catch((error) =>
      Effect.gen(function* () {
        yield* Effect.logWarning("Image upload failed", { reason: describeError(error) });
        yield* composerEvent(ctx, { kind: "upload", localId: intent.localId, status: "failed", error: describeError(error) });
      }),
    ),
  );

/**
 * Attaches the active editor: a selection (or an unsaved buffer) is uploaded as a text file and sent as a
 * file record; otherwise the file itself is sent as a mention by path, which the agent reads in place.
 */
const attachEditor = (ctx: PanelContext) =>
  Effect.gen(function* () {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return yield* new CommandRejected({ command: "attach", detail: "no file is open in the editor" });
    const { document, selection } = editor;
    const name = basename(document.fileName) || "untitled";
    if (selection.isEmpty && !document.isUntitled) {
      return yield* composerEvent(ctx, { kind: "context", context: { kind: "mention", path: document.uri.fsPath, label: name } });
    }
    const text = document.getText(selection.isEmpty ? undefined : selection);
    const lines = selection.isEmpty ? "" : selection.start.line === selection.end.line ? `:${selection.start.line + 1}` : `:${selection.start.line + 1}-${selection.end.line + 1}`;
    const label = `${name}${lines}`;
    const bytes = new TextEncoder().encode(text);
    const attachmentId = yield* uploadAttachment({ kind: "file", name: label, mimeType: "text/plain", bytes }, () => {});
    yield* composerEvent(ctx, { kind: "context", context: { kind: "file", attachmentId, name: label, mimeType: "text/plain", sizeBytes: bytes.byteLength, label } });
  });

/** Answers a secret card. The values go straight to T3; nothing here logs them. */
const answerSecret = (requestId: string, values: Readonly<Record<string, string>>, ctx: PanelContext) =>
  Effect.gen(function* () {
    const threadId = yield* currentThread(ctx);
    const projection = yield* projectionOf(threadId);
    const item = projection.turnItems.find((i) => i.id === requestId);
    const fields = item && item.type === "secret_request" && "fields" in item ? item.fields : undefined;
    // Unknown item: the panel's convention (one field named "secret" means a plain secret request).
    const hasFields = fields !== undefined ? fields.length > 0 : !(Object.keys(values).length === 1 && "secret" in values);
    yield* answerSecretRequest(secretAnswer(threadId, requestId, values, hasFields));
    yield* Effect.logInfo("Secret request answered", { requestId });
  });
