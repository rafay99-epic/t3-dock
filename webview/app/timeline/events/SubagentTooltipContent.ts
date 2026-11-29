// Ports T3 web components/chat/SubagentTooltipContent.tsx as plain text for a title attribute: the
// agent's title, model, status and elapsed time, workspace rows, and a preview of its output.
import type {
  OrchestrationProjectShell,
  OrchestrationV2Subagent,
  OrchestrationV2ThreadShell,
  OrchestrationV2TurnItemStatus,
  ServerProvider,
} from "@t3tools/contracts";
import { resolveSubagentMetadata, subagentDetailPreview } from "@t3tools/client-runtime/state/subagent-display";
import { deriveProviderInstanceEntries, shouldShowInstanceBadge } from "./providers.ts";

export function subagentTooltipText(props: {
  readonly title: string;
  readonly model: string | null;
  readonly providerInstanceId: string;
  readonly origin: OrchestrationV2Subagent["origin"];
  readonly modelSelection?: OrchestrationV2Subagent["modelSelection"] | undefined;
  readonly providers: ReadonlyArray<ServerProvider>;
  readonly elapsed: string;
  readonly status: OrchestrationV2TurnItemStatus;
  readonly result?: string | null | undefined;
  readonly progress?: string | null | undefined;
  readonly parentThread?: OrchestrationV2ThreadShell | undefined;
  readonly childThread?: OrchestrationV2ThreadShell | undefined;
  readonly parentProject?: OrchestrationProjectShell | undefined;
  readonly childProject?: OrchestrationProjectShell | undefined;
}): string {
  const provider = props.providers.find((candidate) => candidate.instanceId === props.providerInstanceId);
  const childSelection = props.modelSelection ?? (props.origin === "app_owned" ? props.childThread?.modelSelection : undefined);
  const { modelLabel, workspace } = resolveSubagentMetadata({
    model: props.model,
    modelSelection: childSelection,
    provider,
    parentThread: props.parentThread,
    childThread: props.childThread,
    parentProject: props.parentProject,
    childProject: props.childProject,
  });
  const entries = deriveProviderInstanceEntries(props.providers);
  const entry = entries.find((candidate) => candidate.instanceId === provider?.instanceId);
  const showInstanceBadge = entry !== undefined && shouldShowInstanceBadge(entry, entries);
  const preview = subagentDetailPreview(props);
  return [
    props.title,
    showInstanceBadge ? `${modelLabel} · ${entry.displayName}` : modelLabel,
    [props.status, props.elapsed].filter(Boolean).join("  "),
    ...workspace.map(({ label, value }) => `${label}: ${value}`),
    ...(preview ? [preview] : []),
  ].join("\n");
}
