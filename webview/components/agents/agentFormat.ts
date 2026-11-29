// Display helpers for agent cards and the family overlay: provider and model names from the catalog,
// status words and meta lines, and a once-a-second clock for elapsed times. Icons live in icons.tsx.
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

/** A provider's name from its driver or instance id ("claudeAgent", "opencode_command_code"), unless the catalog names it. */
function providerLabel(provider: string, catalogLabel?: string): string {
  const key = provider.toLowerCase();
  return catalogLabel ?? PROVIDERS.find(([prefix]) => key.startsWith(prefix))?.[1] ?? provider;
}

/** "claude-opus-5-5" -> "Opus 5.5"; "hub/x/glm-5.3-flash" -> "glm-5.3-flash". Used when the catalog doesn't name it. */
export function shortModelName(slug: string): string {
  const last = slug.split("/").at(-1) ?? slug;
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(last);
  if (claude?.[1] && claude[2]) return `${claude[1][0]?.toUpperCase()}${claude[1].slice(1)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  return last;
}

/** The model's display name and provider, from the catalog (`models` message) when it lists the model. */
export function describeModel(model: ModelRef | null, catalog: readonly ModelOptionView[]) {
  if (!model) return null;
  const option = catalog.find((o) => o.instanceId === model.instanceId && o.model === model.model);
  const name = option?.label && option.label !== option.model ? option.label : shortModelName(model.model);
  return { name, driver: option?.provider ?? model.provider, providerLabel: providerLabel(model.provider, option?.providerLabel) };
}

/** The status word that leads every card and family row meta line (the icon comes from StatusIcon). */
export const STATUS_LABEL: Record<Status, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Needs input",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

/**
 * The meta line after the status word: "Explore · Sonnet 5.5". Drops the model when the title already
 * names it ("Council review: GLM 5.3 Flash") and shows "general-purpose" as "General".
 */
export function metaText(title: string, kind: string | null, modelName: string | undefined): string {
  const named = modelName !== undefined && title.toLowerCase().includes(modelName.toLowerCase());
  return [kind === "general-purpose" ? "General" : kind, named ? undefined : modelName].filter(Boolean).join(" · ");
}

export const isLive = (status: Status) => status === "running" || status === "queued" || status === "waiting";

/** Now, re-rendering once a second while `active`; static otherwise. */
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

/** "1m 12s" from start to completion, or to now while live; null without a start or a finished end. */
export function elapsed(status: Status, startedAt: number | null, completedAt: number | null, now: number): string | null {
  if (startedAt === null) return null;
  if (completedAt === null && !isLive(status)) return null;
  return formatDuration((completedAt ?? now) - startedAt);
}

/** A model's key in sets and option values. */
export const modelKey = (m: { readonly instanceId: string; readonly model: string }) => `${m.instanceId}\u0000${m.model}`;

/** The catalog grouped by provider label, in catalog order. */
export function byProvider(catalog: readonly ModelOptionView[]): Map<string, ModelOptionView[]> {
  const groups = new Map<string, ModelOptionView[]>();
  for (const option of catalog) groups.set(option.providerLabel, [...(groups.get(option.providerLabel) ?? []), option]);
  return groups;
}
