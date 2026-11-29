// The composer for an existing thread, wired the way T3 web's ChatView.tsx and useComposerSend.ts
// wire ChatComposer: the composer lane under the timeline, queued runs above it, and the sends from
// client-runtime operations/commands.ts (startThreadTurn, interruptThreadTurn, respond, dismiss).
import { useState, type ReactNode } from "react";
import {
  CommandId,
  DEFAULT_RUNTIME_MODE,
  MessageId,
  RunId,
  ThreadId,
  type ModelSelection,
  type OrchestrationV2Command,
  type RuntimeMode,
} from "@t3tools/contracts";
import { t3, useT3 } from "../t3/client.ts";
import type { ThreadTimeline } from "../timeline/useThreadTimeline.ts";
import { ChatComposer, type ComposerSendInput } from "./ChatComposer.tsx";
import { ComposerSurface } from "./ComposerSurface.tsx";
import { resolveCompatibleRuntimeMode } from "./Permissions.tsx";
import { useServerConfig } from "./providers.tsx";
import { QueuedRunsControl } from "./QueuedRunsControl.tsx";

const newCommandId = () => CommandId.make(crypto.randomUUID());
const dispatch = (command: OrchestrationV2Command) => t3.call((rpc) => rpc["orchestration.dispatchCommand"](command));

/** The column wrapper T3 puts around the composer: lane padding, content width, bottom inset. */
export function ComposerLane({ children, top }: { children: ReactNode; top?: ReactNode }) {
  return (
    <div data-chat-composer-overlay="true" className="relative z-20 w-full shrink-0 pt-1.5 sm:pt-2">
      <div className="chat-composer-lane w-full">
        <div data-chat-composer-stack="true" className="group/composer-stack relative z-10 mx-auto w-full max-w-(--chat-content-max-width)">
          {top}
          <div className="relative z-10">
            {children}
            <div aria-hidden className="h-[calc(env(safe-area-inset-bottom)+1rem)] sm:h-[calc(env(safe-area-inset-bottom)+1.25rem)]" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function Composer({ threadId, timeline }: { threadId: string; timeline: ThreadTimeline }) {
  // Draft state (prompt, picks, question answers) belongs to one thread.
  return <ThreadComposer key={threadId} threadId={threadId} timeline={timeline} />;
}

function ThreadComposer({ threadId, timeline }: { threadId: string; timeline: ThreadTimeline }) {
  const shellThread = useT3((s) => s.shell.threads.get(threadId));
  const online = useT3((s) => s.connection.kind === "online");
  const serverConfig = useServerConfig();
  const thread = timeline.projection.thread;
  const [pickedSelection, setPickedSelection] = useState<ModelSelection | null>(null);
  const [pickedRuntimeMode, setPickedRuntimeMode] = useState<RuntimeMode | null>(null);

  const selection = pickedSelection ?? shellThread?.modelSelection ?? thread.modelSelection;
  const threadRuntimeMode = shellThread?.runtimeMode ?? thread.runtimeMode;
  const provider = serverConfig?.providers.find((p) => p.instanceId === selection.instanceId);
  const { modes, mode: runtimeMode } = resolveCompatibleRuntimeMode(pickedRuntimeMode ?? threadRuntimeMode, provider?.supportedRuntimeModes);
  const defaultRuntimeMode = serverConfig?.settings.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE;

  const approvals = [...timeline.pendingApprovals.values()];
  const feedbackApproval = approvals[0]?.supportsFeedback === true && approvals[0].responseCapability === "live" ? approvals[0] : null;
  const typedThreadId = ThreadId.make(threadId);

  const onSend = async ({ text, attachments, mode }: ComposerSendInput) => {
    if (runtimeMode !== threadRuntimeMode) {
      await dispatch({ type: "thread.runtime-mode.set", commandId: newCommandId(), threadId: typedThreadId, runtimeMode });
    }
    // useComposerSend: a message sent over pending approvals declines them to redirect the agent;
    // when the shown approval takes feedback, the text goes to it instead.
    if (feedbackApproval && attachments.length === 0) {
      await dispatch({ type: "runtime-request.respond", commandId: newCommandId(), threadId: typedThreadId, requestId: feedbackApproval.requestId, decision: "decline", feedback: text });
      return;
    }
    await Promise.all(
      approvals
        .filter((approval) => approval.responseCapability === "live")
        .map((approval) => dispatch({ type: "runtime-request.respond", commandId: newCommandId(), threadId: typedThreadId, requestId: approval.requestId, decision: "decline" })),
    );
    const commandId = newCommandId();
    await dispatch({
      type: "message.dispatch",
      commandId,
      createdBy: "user",
      creationSource: "web",
      threadId: typedThreadId,
      messageId: MessageId.make(commandId),
      text,
      attachments,
      modelSelection: selection,
      ...(mode === "queue" ? {} : { deliveryIntent: mode }),
      dispatchMode: mode === "queue" ? { type: "queue_after_active" } : { type: "start_immediately" },
    });
  };

  return (
    <ComposerLane top={<QueuedRunsControl threadId={threadId} projection={timeline.projection} />}>
      <div className="relative">
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
            <div className="relative z-10">
              <ChatComposer
                ariaLabel={shellThread ? `Message ${shellThread.title}` : "Message"}
                serverConfig={serverConfig}
                selection={selection}
                onSelectionChange={setPickedSelection}
                runtimeMode={runtimeMode}
                runtimeModes={modes}
                showPermissionsChip={runtimeMode !== defaultRuntimeMode}
                onRuntimeModeChange={setPickedRuntimeMode}
                run={{
                  isRunning: timeline.isWorking,
                  canInterrupt: timeline.activeRunId !== null,
                  runId: timeline.activeRunId,
                  // A send over shown approvals steers the waiting turn; T3's default is steer too.
                  followUp: "steer",
                  canSteer: true,
                }}
                pendingUserInputs={timeline.pendingUserInputs}
                approvalPlaceholder={
                  approvals.length === 0 ? null : feedbackApproval ? "Send feedback to decline this request" : "Send a message to decline and redirect the agent"
                }
                sendDisabledReason={online ? null : "Environment disconnected"}
                autoFocus
                onSend={onSend}
                onInterrupt={() => {
                  const runId = timeline.activeRunId;
                  if (runId) void dispatch({ type: "run.interrupt", commandId: newCommandId(), threadId: typedThreadId, runId: RunId.make(runId) });
                }}
                onRespond={async (requestId, answers) => {
                  await dispatch({ type: "runtime-request.respond", commandId: newCommandId(), threadId: typedThreadId, requestId, answers });
                }}
                onDismissQuestion={(requestId) => {
                  void dispatch({ type: "thread.user-input.dismiss", commandId: newCommandId(), threadId: typedThreadId, requestId });
                }}
              />
            </div>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </div>
    </ComposerLane>
  );
}
