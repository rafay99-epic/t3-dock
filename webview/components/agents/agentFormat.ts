import { useEffect, useState } from "react";
import type { AgentCardView, ModelOptionView, ModelRef } from "../../../src/panel/protocol.ts";
import { formatDuration } from "../format.ts";

type Status = AgentCardView["status"];

const PROVIDERS: readonly (readonly [prefix: string, label: string])[] = [
  ["claude", "Claude"],
  ["codex", "Codex"],
  ["opencode", "OpenCode"],
  ["cursor", "Cursor"],
  ["gemini", "Gemini"],
  ["copilot", "Copilot"],
];

function providerLabel(provider: string, catalogLabel?: string): string {
  const key = provider.toLowerCase();
  return catalogLabel ?? PROVIDERS.find(([prefix]) => key.startsWith(prefix))?.[1] ?? provider;
}

export function shortModelName(slug: string): string {
  const last = slug.split("/").at(-1) ?? slug;
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(last);
  if (claude?.[1] && claude[2]) return `${claude[1][0]?.toUpperCase()}${claude[1].slice(1)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  return last;
}

export function describeModel(model: ModelRef | null, catalog: readonly ModelOptionView[]) {
  if (!model) return null;
  const option = catalog.find((o) => o.instanceId === model.instanceId && o.model === model.model);
  const name = option?.label && option.label !== option.model ? option.label : shortModelName(model.model);
  return { name, driver: option?.provider ?? model.provider, providerLabel: providerLabel(model.provider, option?.providerLabel) };
}

export const STATUS_LABEL: Record<Status, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Needs input",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

export function metaText(title: string, kind: string | null, modelName: string | undefined): string {
  const named = modelName !== undefined && title.toLowerCase().includes(modelName.toLowerCase());
  return [kind === "general-purpose" ? "General" : kind, named ? undefined : modelName].filter(Boolean).join(" · ");
}

export const isLive = (status: Status) => status === "running" || status === "queued" || status === "waiting";

export function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function elapsed(status: Status, startedAt: number | null, completedAt: number | null, now: number): string | null {
  if (startedAt === null) return null;
  if (completedAt === null && !isLive(status)) return null;
  return formatDuration((completedAt ?? now) - startedAt);
}

export const modelKey = (m: { readonly instanceId: string; readonly model: string }) => `${m.instanceId}\u0000${m.model}`;

export function byProvider(catalog: readonly ModelOptionView[]): Map<string, ModelOptionView[]> {
  const groups = new Map<string, ModelOptionView[]>();
  for (const option of catalog) groups.set(option.providerLabel, [...(groups.get(option.providerLabel) ?? []), option]);
  return groups;
}
