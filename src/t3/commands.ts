// Every write the composer makes to T3: payload builders (pure, tested in test/writing.test.ts) and the
// Effects that send them. Payloads follow T3's own client (client-runtime operations/commands.ts).
import * as Effect from "effect/Effect";
import {
  CommandId,
  ComposerContextId,
  EnvironmentId,
  MessageId,
  ProjectId,
  ThreadId,
  TurnItemId,
  type ChatAttachment,
  type ComposerContextRecord,
  type ModelSelection,
  type OrchestrationMessageContext,
  type OrchestrationV2Command,
  type OrchestrationV2ThreadLaunchInput,
  type OrchestrationV2ThreadLaunchWorkspaceStrategy,
  type SecretRequestAnswerInput,
} from "@t3tools/contracts";
import { CommandRejected, NotConnected, describeError } from "../errors.ts";
import type { ComposerContext, ComposerImage, RuntimeModeValue } from "../panel/protocol.ts";
import { Connection } from "./connection.ts";

export type SendMode = "send" | "steer" | "queue";
type MessageDispatch = Extract<OrchestrationV2Command, { type: "message.dispatch" }>;

export const newCommandId = () => CommandId.make(crypto.randomUUID());

/**
 * How a message is delivered. Idle: start now. While a run is active, steer redirects it (T3 starts
 * immediately with deliveryIntent steer) and queue waits for it to end (queue_after_active).
 */
export function delivery(mode: SendMode): Pick<MessageDispatch, "deliveryIntent" | "dispatchMode"> {
  switch (mode) {
    case "send":
      return { deliveryIntent: "auto", dispatchMode: { type: "start_immediately" } };
    case "steer":
      return { deliveryIntent: "steer", dispatchMode: { type: "start_immediately" } };
    case "queue":
      return { dispatchMode: { type: "queue_after_active" } };
  }
}

// Context ids follow T3's `<kind>_<producer id>` and its id alphabet; anything else is slugged + hashed.
const CONTEXT_ID = /^[a-z0-9_-]{1,128}$/i;
function contextId(kind: string, producer: string): ComposerContextId {
  const id = `${kind}_${producer}`;
  if (CONTEXT_ID.test(id)) return ComposerContextId.make(id);
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193) >>> 0;
  return ComposerContextId.make(`${id.replace(/[^a-z0-9_-]+/gi, "-").slice(0, 48)}-${hash.toString(16)}`);
}
const label = (text: string, kind: string) => text.replace(/[[\]\\\r\n]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || kind;

/** The images as T3 chat attachments. */
export const chatAttachments = (images: readonly ComposerImage[]): ChatAttachment[] =>
  images.map((i) => ({ type: "image", id: i.attachmentId, name: i.name, mimeType: i.mimeType, sizeBytes: i.sizeBytes }));

/**
 * The message's context records: one per chip, plus one per image, as T3 web sends them. Thread records
 * name the environment the thread lives in (the server's own), so they need its id.
 */
export function contextRecords(contexts: readonly ComposerContext[], images: readonly ComposerImage[], environmentId: string | null): ComposerContextRecord[] {
  const records = contexts.map((c): ComposerContextRecord => {
    switch (c.kind) {
      case "thread": {
        if (environmentId === null) throw new Error("The server's environment isn't known yet; try again in a moment");
        const title = label(c.title, "thread");
        return { version: 1, kind: "thread", contextId: contextId("thread", c.threadId), label: title, environmentId: EnvironmentId.make(environmentId), threadId: ThreadId.make(c.threadId), title };
      }
      case "skill":
        return { version: 1, kind: "skill", contextId: contextId("skill", c.name), label: label(c.name, "skill"), name: c.name };
      case "mention":
        return { version: 1, kind: "mention", contextId: contextId("mention", c.path), label: label(c.label, "mention"), path: c.path };
      case "file":
        return { version: 1, kind: "file", contextId: contextId("file", c.attachmentId), label: label(c.label, "file"), attachmentId: c.attachmentId, name: c.name, mimeType: c.mimeType, sizeBytes: c.sizeBytes };
    }
  });
  const imageRecords = images.map(
    (i): ComposerContextRecord => ({ version: 1, kind: "image", contextId: contextId("image", i.attachmentId), label: label(i.name, "image"), attachmentId: i.attachmentId, name: i.name, mimeType: i.mimeType, sizeBytes: i.sizeBytes }),
  );
  // One record per id: the same thread or skill picked twice is one chip.
  const seen = new Set<string>();
  return [...records, ...imageRecords].filter((r) => {
    if (seen.has(r.contextId)) return false;
    seen.add(r.contextId);
    return true;
  });
}

const messageContext = (records: readonly ComposerContextRecord[]): OrchestrationMessageContext | undefined => (records.length > 0 ? { version: 1, records } : undefined);

/** Snippets uploaded as files ride as attachments next to the images. */
const fileAttachments = (contexts: readonly ComposerContext[]): ChatAttachment[] =>
  contexts.flatMap((c) => (c.kind === "file" ? [{ type: "file" as const, id: c.attachmentId, name: c.name, mimeType: c.mimeType, sizeBytes: c.sizeBytes }] : []));

export interface MessageInput {
  readonly threadId: string;
  readonly text: string;
  readonly mode: SendMode;
  readonly images: readonly ComposerImage[];
  readonly contexts: readonly ComposerContext[];
  readonly environmentId: string | null;
  /** Set after a model switch: the next message carries the new model. */
  readonly modelSelection?: ModelSelection | undefined;
}

/** message.dispatch for a composer send. */
export function messageDispatch(input: MessageInput, ids = { commandId: newCommandId(), messageId: MessageId.make(crypto.randomUUID()) }): MessageDispatch {
  const context = messageContext(contextRecords(input.contexts, input.images, input.environmentId));
  return {
    type: "message.dispatch",
    commandId: ids.commandId,
    createdBy: "user",
    creationSource: "web",
    threadId: ThreadId.make(input.threadId),
    messageId: ids.messageId,
    text: input.text,
    ...(context ? { context } : {}),
    attachments: [...chatAttachments(input.images), ...fileAttachments(input.contexts)],
    ...(input.modelSelection ? { modelSelection: input.modelSelection } : {}),
    ...delivery(input.mode),
  };
}

/** A thread title from the first message: its first line, trimmed to 80 characters. */
export function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return (line.length > 80 ? `${line.slice(0, 79).trimEnd()}...` : line) || "New thread";
}

export interface LaunchInput {
  readonly projectId: string;
  readonly text: string;
  readonly images: readonly ComposerImage[];
  readonly contexts: readonly ComposerContext[];
  readonly environmentId: string | null;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeModeValue;
  readonly interactionMode: "default" | "plan";
  readonly workspace: OrchestrationV2ThreadLaunchWorkspaceStrategy;
}

/** orchestration.launchThread for the new-thread composer. T3 generates the real title from the message. */
export function launchInput(input: LaunchInput, commandId = newCommandId()): OrchestrationV2ThreadLaunchInput {
  const context = messageContext(contextRecords(input.contexts, input.images, input.environmentId));
  return {
    commandId,
    creationSource: "web",
    projectId: ProjectId.make(input.projectId),
    title: titleFrom(input.text),
    generateTitle: true,
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: input.interactionMode,
    workspaceStrategy: input.workspace,
    initialMessage: {
      messageId: MessageId.make(crypto.randomUUID()),
      text: input.text,
      ...(context ? { context } : {}),
      attachments: [...chatAttachments(input.images), ...fileAttachments(input.contexts)],
    },
  };
}

/**
 * The secrets.answerRequest payload. `requestId` is the secret request's turn item id. A request without
 * fields has one field named "secret"; no values at all means decline.
 */
export function secretAnswer(threadId: string, requestId: string, values: Readonly<Record<string, string>>, hasFields: boolean): SecretRequestAnswerInput {
  const filled = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim().length > 0));
  const base = { threadId: ThreadId.make(threadId), turnItemId: TurnItemId.make(requestId) };
  if (Object.keys(filled).length === 0) return { ...base, answer: { type: "decline" } };
  if (!hasFields) return { ...base, answer: { type: "save", secret: filled["secret"] ?? Object.values(filled)[0] ?? "" } };
  return { ...base, answer: { type: "save", values: filled } };
}

const rejected = (command: string) => (error: unknown) => (error instanceof NotConnected ? error : new CommandRejected({ command, detail: describeError(error) }));

/** Sends one orchestration command. Failures are CommandRejected (or NotConnected while reconnecting). */
export const dispatch = (command: OrchestrationV2Command) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    yield* Effect.logDebug("Dispatching", { command: command.type });
    return yield* connection.call((rpc) => rpc["orchestration.dispatchCommand"](command)).pipe(Effect.mapError(rejected(command.type)));
  });

/** Starts a thread; resolves with its id. */
export const launchThread = (input: OrchestrationV2ThreadLaunchInput) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    const result = yield* connection.call((rpc) => rpc["orchestration.launchThread"](input)).pipe(Effect.mapError(rejected("launchThread")));
    return result.threadId;
  });

/** Answers a secret request. The values go straight to T3 and are never logged. */
export const answerSecretRequest = (input: SecretRequestAnswerInput) =>
  Effect.gen(function* () {
    const connection = yield* Connection;
    yield* connection.call((rpc) => rpc["secrets.answerRequest"](input)).pipe(Effect.mapError(rejected("secrets.answerRequest")));
  });
