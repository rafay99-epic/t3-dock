// Panel intents for the agents features: stop a subagent, the family overlay, hand off to another model
// (delegated_task.request), send to several models (launchThread per model), fork / side chat / merge
// back, and Add project. Returns null for intents this module doesn't handle.
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as vscode from "vscode";
import {
  DEFAULT_RUNTIME_MODE,
  ModelSelection,
  ProjectId,
  ThreadId,
  type OrchestrationV2Command,
  type OrchestrationV2ThreadLaunchWorkspaceStrategy,
  type RuntimeMode,
} from "@t3tools/contracts";
import { familyMembers } from "../../model/agents.ts";
import { projectScope } from "../../model/projects.ts";
import { CommandRejected, NotConnected, describeError } from "../../errors.ts";
import { Connection } from "../../t3/connection.ts";
import { Shell } from "../../t3/shell.ts";
import { Threads } from "../../t3/threads.ts";
import type { ModelPick, PanelIntent } from "../protocol.ts";
import { newCommandId, type PanelContext } from "../intents.ts";

/** An agents action that can't run in the current state (no thread open, no run to attach to...). */
export class AgentActionUnavailable extends Data.TaggedError("AgentActionUnavailable")<{ readonly reason: string }> {
  override get message() {
    return this.reason;
  }
}

const LIVE_RUN = new Set(["queued", "preparing", "starting", "running", "waiting"]);
/** Client-made commands say who made them; the panel is a user-facing client like T3 web. */
const BY_USER = { createdBy: "user", creationSource: "web" } as const;

const openThreadId = (ctx: PanelContext) =>
  SubscriptionRef.get(ctx.openThread).pipe(
    Effect.flatMap((id) => (id === null ? Effect.fail(new AgentActionUnavailable({ reason: "No thread is open" })) : Effect.succeed(id))),
  );

/** The open thread's projection, from the panel's live subscription. */
const openProjection = (ctx: PanelContext) =>
  Effect.gen(function* () {
    const threadId = yield* openThreadId(ctx);
    const threads = yield* Threads;
    const state = yield* Effect.scoped(threads.watch(threadId).pipe(Effect.flatMap(SubscriptionRef.get)));
    if (state.projection === null) return yield* new AgentActionUnavailable({ reason: "The thread is still loading" });
    return state.projection;
  });

/** Dispatches one orchestration command; a server refusal becomes CommandRejected. */
const dispatch = (command: OrchestrationV2Command) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    yield* connection.call((rpc) => rpc["orchestration.dispatchCommand"](command)).pipe(
      Effect.mapError((error) => (error instanceof NotConnected ? error : new CommandRejected({ command: command.type, detail: describeError(error) }))),
    );
    yield* Effect.logInfo("Dispatched", { command: command.type });
  });

const decodeSelection = (pick: ModelPick) =>
  Schema.decodeUnknownEffect(ModelSelection)({ instanceId: pick.instanceId, model: pick.model }).pipe(
    Effect.mapError(() => new AgentActionUnavailable({ reason: `Unknown model ${pick.model}` })),
  );

const titleSeed = (text: string, max = 60) => {
  const line = text.trim().split("\n", 1)[0]?.trim() ?? "";
  return line.length > max ? `${line.slice(0, max - 3)}...` : line || "New thread";
};

/** Last path segment of a model slug ("hub/x/glm-5.3-flash" -> "glm-5.3-flash"). */
const shortModel = (model: string) => model.split("/").at(-1) ?? model;

/** Adds an open folder as a T3 project (projects.mutate project.create); the shell stream then updates the scope. */
function addProject(path: string, ctx: PanelContext) {
  return Effect.gen(function* () {
    // The path comes from the panel: only folders open in this window may be added.
    const open = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath);
    if (!open.includes(path)) return yield* new AgentActionUnavailable({ reason: "Only a folder open in this window can be added" });
    const connection = yield* Connection;
    const projectId = ProjectId.make(crypto.randomUUID());
    const title = path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
    yield* connection.call((rpc) =>
      rpc["projects.mutate"]({ type: "project.create", commandId: newCommandId(), projectId, title, workspaceRoot: path, defaultModelSelection: null }),
    ).pipe(Effect.mapError((error) => (error instanceof NotConnected ? error : new CommandRejected({ command: "project.create", detail: describeError(error) }))));
    yield* Effect.logInfo("Added project", { projectId });
    yield* SubscriptionRef.set(ctx.chosenProject, projectId);
  });
}

function stopSubagent(subagentId: string, ctx: PanelContext) {
  return Effect.gen(function* () {
    const projection = yield* openProjection(ctx);
    const subagent = projection.subagents.find((s) => s.id === subagentId);
    if (!subagent?.runId) return yield* new AgentActionUnavailable({ reason: "That subagent can't be stopped from here" });
    yield* dispatch({ type: "subagent.stop", commandId: newCommandId(), threadId: subagent.threadId, runId: subagent.runId, subagentId: subagent.id });
  });
}

/** How long the family waits for a parent's snapshot (for its subagents' status) before going without. */
const PARENT_SNAPSHOT_WAIT = "3 seconds";

/** A thread's subagent records from its live snapshot, or none if it doesn't arrive in time. */
const subagentRecords = (threadId: string) =>
  Effect.gen(function* () {
    const threads = yield* Threads;
    const state = yield* threads.watch(threadId);
    const loaded = yield* SubscriptionRef.changes(state).pipe(
      Stream.filter((s) => s.projection !== null),
      Stream.runHead,
      Effect.timeoutOption(PARENT_SNAPSHOT_WAIT),
    );
    return Option.flatten(loaded).pipe(Option.match({ onNone: () => [], onSome: (s) => s.projection?.subagents ?? [] }));
  }).pipe(Effect.scoped);

/**
 * Fetches the open thread's family and posts it for the Agents overlay. Reads only: the family, plus
 * the snapshots of threads that have provider subagents, whose status only their parent records.
 */
function sendFamily(ctx: PanelContext) {
  return Effect.gen(function* () {
    const threadId = yield* openThreadId(ctx);
    const connection = yield* Connection;
    const family = yield* connection.call((rpc) => rpc["orchestration.getThreadFamily"]({ threadId: ThreadId.make(threadId) }));
    const parents = new Set(family.threads.flatMap((t) => (t.creationSource === "provider" && t.lineage.parentThreadId ? [t.lineage.parentThreadId] : [])));
    const records = yield* Effect.forEach(parents, subagentRecords, { concurrency: "unbounded" });
    yield* ctx.post({ type: "family", threadId, members: familyMembers(family.threads, threadId, records.flat()) });
  });
}

/** Hands a task to another model as a delegated thread of the open thread's current (else latest) run. */
function delegateTask(intent: Extract<PanelIntent, { type: "delegateTask" }>, ctx: PanelContext) {
  return Effect.gen(function* () {
    const projection = yield* openProjection(ctx);
    const run = projection.runs.findLast((r) => LIVE_RUN.has(r.status)) ?? projection.runs.at(-1);
    if (!run?.rootNodeId) return yield* new AgentActionUnavailable({ reason: "Send a message first: a hand-off attaches to a run" });
    const task = intent.task.trim();
    if (task === "") return yield* new AgentActionUnavailable({ reason: "Say what the other model should do" });
    const modelSelection = yield* decodeSelection(intent.model);
    const title = intent.title?.trim() || titleSeed(task);
    yield* dispatch({
      type: "delegated_task.request",
      ...BY_USER,
      commandId: newCommandId(),
      parentThreadId: projection.thread.id,
      parentRunId: run.id,
      parentNodeId: run.rootNodeId,
      task,
      title,
      modelSelection,
      runtimeMode: projection.thread.runtimeMode,
      interactionMode: "default",
    });
  });
}

export interface LaunchSeveralInput {
  readonly projectId: string;
  readonly text: string;
  readonly models: readonly ModelPick[];
  readonly runtimeMode?: RuntimeMode;
  /** Defaults to a fresh worktree per model from `baseRef` ("HEAD"), so siblings don't edit the same files. */
  readonly workspaceStrategy?: OrchestrationV2ThreadLaunchWorkspaceStrategy;
  readonly baseRef?: string;
}

/**
 * "Send to several models" (the writing agent's hook): one prompt launches one thread per model
 * (orchestration.launchThread each), siblings titled "<prompt> · <model>". Launches run in parallel;
 * a model that fails is logged and the rest still launch. Fails only when none launched. Returns the
 * new thread ids in model order.
 */
export function launchSeveral(input: LaunchSeveralInput) {
  return Effect.gen(function* () {
    const connection = yield* Connection;
    if (input.text.trim() === "") return yield* new AgentActionUnavailable({ reason: "Write a prompt first" });
    const seed = titleSeed(input.text, 48);
    const workspaceStrategy = input.workspaceStrategy ?? { type: "worktree", baseRef: input.baseRef ?? "HEAD" };
    const outcomes = yield* Effect.forEach(
      input.models,
      (pick) =>
        Effect.gen(function* () {
          const modelSelection = yield* decodeSelection(pick);
          const result = yield* connection.call((rpc) =>
            rpc["orchestration.launchThread"]({
              commandId: newCommandId(),
              creationSource: "web",
              threadId: ThreadId.make(crypto.randomUUID()),
              projectId: ProjectId.make(input.projectId),
              title: `${seed} · ${shortModel(pick.model)}`,
              modelSelection,
              runtimeMode: input.runtimeMode ?? DEFAULT_RUNTIME_MODE,
              interactionMode: "default",
              workspaceStrategy,
              initialMessage: { text: input.text, attachments: [] },
            }),
          );
          return result.threadId;
        }).pipe(
          Effect.tapError((error) => Effect.logWarning("A model in a several-models send failed to launch", { model: pick.model, error: describeError(error) })),
          Effect.result,
        ),
      { concurrency: "unbounded" },
    );
    const launched = outcomes.flatMap((o) => (o._tag === "Success" ? [o.success] : []));
    const failed = outcomes.flatMap((o) => (o._tag === "Failure" ? [describeError(o.failure)] : []));
    if (launched.length === 0) return yield* new CommandRejected({ command: "orchestration.launchThread", detail: failed[0] ?? "nothing launched" });
    yield* Effect.logInfo("Launched sibling threads", { launched: launched.length, failed: failed.length });
    return { launched, failed };
  });
}

/** sendToModels from the panel: the project is the open thread's, else the panel's scope. Opens the first sibling. */
function sendToModels(intent: Extract<PanelIntent, { type: "sendToModels" }>, ctx: PanelContext) {
  return Effect.gen(function* () {
    const shell = yield* SubscriptionRef.get((yield* Shell).state);
    const openId = yield* SubscriptionRef.get(ctx.openThread);
    const open = openId === null ? undefined : shell.threads.get(openId);
    const scope = projectScope(shell, (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.fsPath), yield* SubscriptionRef.get(ctx.chosenProject));
    const projectId = open?.projectId ?? (scope.kind === "project" ? scope.project.id : null);
    if (projectId === null) return yield* new AgentActionUnavailable({ reason: "Open a T3 project first" });
    const { launched, failed } = yield* launchSeveral({
      projectId,
      text: intent.text,
      models: intent.models,
      ...(open ? { runtimeMode: open.runtimeMode } : {}),
      ...(open?.branch ? { baseRef: open.branch } : {}),
    });
    if (failed.length > 0) yield* ctx.post({ type: "error", message: `${failed.length} of ${intent.models.length} models didn't start: ${failed[0]}` });
    const first = launched[0];
    if (first) yield* SubscriptionRef.set(ctx.openThread, first);
  });
}

/** Forks the open thread at a run (or its latest stable point), optionally as a side chat, and opens the fork. */
function forkThread(intent: Extract<PanelIntent, { type: "forkThread" }>, ctx: PanelContext) {
  return Effect.gen(function* () {
    const projection = yield* openProjection(ctx);
    const run = intent.runId === undefined ? undefined : projection.runs.find((r) => r.id === intent.runId);
    if (intent.runId !== undefined && !run) return yield* new AgentActionUnavailable({ reason: "That turn isn't loaded" });
    const targetThreadId = ThreadId.make(crypto.randomUUID());
    yield* dispatch({
      type: "thread.fork",
      ...BY_USER,
      commandId: newCommandId(),
      sourceThreadId: projection.thread.id,
      targetThreadId,
      sourcePoint: run ? { type: "run", runId: run.id } : { type: "latest_stable" },
      ...(intent.sideChat ? { sideChat: true } : {}),
    });
    yield* SubscriptionRef.set(ctx.openThread, targetThreadId);
  });
}

/** Merges the open side chat back into the thread it came from, then opens that thread. */
function mergeBack(ctx: PanelContext) {
  return Effect.gen(function* () {
    const threadId = yield* openThreadId(ctx);
    const shell = yield* SubscriptionRef.get((yield* Shell).state);
    const thread = shell.threads.get(threadId);
    const parent = thread?.lineage.parentThreadId;
    if (!thread || thread.lineage.sideChat !== true || !parent) return yield* new AgentActionUnavailable({ reason: "Only a side chat can be merged back" });
    yield* dispatch({
      type: "thread.merge_back",
      ...BY_USER,
      commandId: newCommandId(),
      sourceThreadId: thread.id,
      targetThreadId: parent,
      sourcePoint: { type: "latest_stable" },
    });
    yield* SubscriptionRef.set(ctx.openThread, parent);
  });
}

export function agentsIntent(intent: PanelIntent, ctx: PanelContext): Effect.Effect<void, unknown, Connection | Threads | Shell> | null {
  switch (intent.type) {
    case "addProject":
      return addProject(intent.path, ctx);
    case "stopSubagent":
      return stopSubagent(intent.subagentId, ctx);
    case "openFamily":
      // In the background: it can wait on a parent's snapshot, and the intent queue mustn't. A read, so
      // a failure is only logged (the overlay keeps its last family).
      return sendFamily(ctx).pipe(
        Effect.catchCause((cause) => Effect.logWarning("Couldn't load the thread family", cause)),
        Effect.forkChild,
        Effect.asVoid,
      );
    case "delegateTask":
      return delegateTask(intent, ctx);
    case "sendToModels":
      return sendToModels(intent, ctx);
    case "forkThread":
      return forkThread(intent, ctx);
    case "mergeBack":
      return mergeBack(ctx);
    default:
      return null;
  }
}
