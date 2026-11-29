// The model catalog from the server's config, as the panel's picker sees it, and the model choices the
// composer turns into T3 model selections. Pure; tested in test/writing.test.ts.
import {
  DEFAULT_RUNTIME_MODE,
  ProviderInstanceId,
  type ModelSelection,
  type ProviderOptionDescriptor,
  type RuntimeMode,
  type ServerConfigStreamEvent,
  type ServerProvider,
  type ServerProviderModel,
} from "@t3tools/contracts";
import type { ModelOptionView, ModelRef } from "../panel/protocol.ts";

/** A model choice from the composer: which model, and the effort when the model has one. */
export interface ModelChoice {
  readonly instanceId: string;
  readonly model: string;
  readonly effort: string | null;
}

/** What the composer needs from the server's config: providers, the environment id, new-thread defaults. */
export interface ServerCatalog {
  readonly providers: readonly ServerProvider[];
  readonly environmentId: string | null;
  readonly defaultModel: ModelSelection | null;
  readonly defaultRuntimeMode: RuntimeMode;
}

export const emptyCatalog: ServerCatalog = { providers: [], environmentId: null, defaultModel: null, defaultRuntimeMode: DEFAULT_RUNTIME_MODE };

/** Folds one subscribeServerConfig event into the catalog; the same object back when nothing it uses changed. */
export function applyServerConfigEvent(catalog: ServerCatalog, event: ServerConfigStreamEvent): ServerCatalog {
  switch (event.type) {
    case "snapshot": {
      const { config } = event;
      return {
        providers: config.providers,
        environmentId: config.environment.environmentId,
        defaultModel: config.settings.defaultModelSelection,
        defaultRuntimeMode: config.settings.defaultRuntimeMode,
      };
    }
    case "providerStatuses":
      return { ...catalog, providers: event.payload.providers };
    case "settingsUpdated":
      return { ...catalog, defaultModel: event.payload.settings.defaultModelSelection, defaultRuntimeMode: event.payload.settings.defaultRuntimeMode };
    default:
      return catalog;
  }
}

type SelectDescriptor = Extract<ProviderOptionDescriptor, { type: "select" }>;

// T3's own list (client-runtime REASONING_EFFORT_OPTION_IDS): option ids that mean "effort".
const EFFORT_IDS = ["reasoningEffort", "effort", "reasoning", "variant", "reasoning_effort", "thinking_level", "thought_level"];

const DRIVER_LABELS: Readonly<Record<string, string>> = {
  claudeAgent: "Claude",
  codex: "Codex",
  opencode: "OpenCode",
  cursor: "Cursor",
  grok: "Grok",
  kiro: "Kiro",
  pi: "Pi",
  fx: "fx",
  muse: "Muse",
  acpRegistry: "ACP",
};

/** The model's effort control, found as T3 finds it: a select marked as reasoning, else a known effort id. */
export function effortDescriptor(model: Pick<ServerProviderModel, "capabilities">): SelectDescriptor | null {
  const selects = (model.capabilities?.optionDescriptors ?? []).filter((d): d is SelectDescriptor => d.type === "select");
  return selects.find((d) => d.role === "reasoning") ?? EFFORT_IDS.flatMap((id) => selects.filter((d) => d.id === id))[0] ?? null;
}

const defaultEffort = (d: SelectDescriptor) => d.currentValue ?? d.options.find((o) => o.isDefault)?.id ?? null;

/** Providers the picker offers: installed, enabled and not marked unavailable. */
const usable = (p: ServerProvider) => p.installed && p.enabled && p.availability !== "unavailable";

export const providerLabel = (p: Pick<ServerProvider, "displayName" | "driver">) => p.displayName ?? DRIVER_LABELS[p.driver] ?? p.driver;

/** Every model the picker offers, grouped by provider in the server's order. Legacy models are left out. */
export function catalogOptions(providers: readonly ServerProvider[]): ModelOptionView[] {
  return providers.filter(usable).flatMap((p) =>
    p.models
      .filter((m) => m.isLegacy !== true)
      .map((m) => {
        const effort = effortDescriptor(m);
        return {
          instanceId: p.instanceId,
          model: m.slug,
          label: m.shortName ?? m.name,
          provider: p.driver,
          providerLabel: providerLabel(p),
          efforts: effort?.options.map((o) => o.id) ?? [],
          effort: effort ? defaultEffort(effort) : null,
        };
      }),
  );
}

/** Skills a user can invoke with `$`, from every usable provider, by name. */
export function catalogSkills(providers: readonly ServerProvider[]): string[] {
  const names = providers.filter(usable).flatMap((p) => p.skills.filter((s) => s.enabled && s.userInvocable !== false).map((s) => s.name));
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

const findModel = (providers: readonly ServerProvider[], instanceId: string, slug: string) =>
  providers.find((p) => p.instanceId === instanceId)?.models.find((m) => m.slug === slug);

/** The T3 model selection for a pick. Effort rides as the model's own effort option; unknown efforts are dropped. */
export function modelSelection(providers: readonly ServerProvider[], pick: ModelChoice): ModelSelection {
  const descriptor = (() => {
    const model = findModel(providers, pick.instanceId, pick.model);
    return model ? effortDescriptor(model) : null;
  })();
  const effort = descriptor && pick.effort !== null && descriptor.options.some((o) => o.id === pick.effort) ? pick.effort : null;
  return {
    instanceId: ProviderInstanceId.make(pick.instanceId),
    model: pick.model,
    ...(descriptor && effort !== null ? { options: [{ id: descriptor.id, value: effort }] } : {}),
  };
}

/** The effort a selection carries, if its model has an effort control. */
/** The effort a selection carries, read by T3's effort option ids (no catalog needed). */
const EFFORT_ID_SET = new Set(EFFORT_IDS);

export function selectionEffortOption(selection: Pick<ModelSelection, "options">): string | null {
  const value = selection.options?.find((o) => EFFORT_ID_SET.has(o.id))?.value;
  return typeof value === "string" ? value : null;
}

export function selectionEffort(providers: readonly ServerProvider[], selection: ModelSelection): string | null {
  const model = findModel(providers, selection.instanceId, selection.model);
  const descriptor = model ? effortDescriptor(model) : null;
  if (!descriptor) return null;
  const value = selection.options?.find((o) => o.id === descriptor.id)?.value;
  return typeof value === "string" ? value : null;
}

/** Names a selection with the catalog's labels (the slug when the catalog doesn't know it). */
export function modelRef(providers: readonly ServerProvider[], selection: ModelSelection): ModelRef {
  const provider = providers.find((p) => p.instanceId === selection.instanceId);
  const model = provider?.models.find((m) => m.slug === selection.model);
  return {
    instanceId: selection.instanceId,
    model: selection.model,
    label: model ? (model.shortName ?? model.name) : selection.model,
    provider: provider?.driver ?? selection.instanceId,
    effort: selectionEffort(providers, selection),
  };
}

/**
 * How a thread moves to another model. Same provider instance: thread.model-selection.set (the next
 * message carries the new model too). Another instance (Claude to Codex, say): provider.switch, which hands
 * the conversation over. Nothing when the selection is unchanged.
 */
export function planModelSwitch(current: ModelSelection, next: ModelSelection): "none" | "thread.model-selection.set" | "provider.switch" {
  if (current.instanceId !== next.instanceId) return "provider.switch";
  const options = (s: ModelSelection) => JSON.stringify([...(s.options ?? [])].sort((a, b) => a.id.localeCompare(b.id)));
  return current.model === next.model && options(current) === options(next) ? "none" : "thread.model-selection.set";
}

/** The first usable model the catalog marks as default, else the first usable model. */
export function catalogDefault(providers: readonly ServerProvider[]): ModelSelection | null {
  const usableProviders = providers.filter(usable);
  for (const p of usableProviders) {
    const model = p.models.find((m) => m.isDefault === true);
    if (model) return { instanceId: p.instanceId, model: model.slug };
  }
  const first = usableProviders.find((p) => p.models.length > 0);
  const model = first?.models[0];
  return first && model ? { instanceId: first.instanceId, model: model.slug } : null;
}

/** A new thread's model: the user's pick, else the project's default, the server's default, the catalog's. */
export function launchModel(
  providers: readonly ServerProvider[],
  pick: ModelChoice | null,
  projectDefault: ModelSelection | null,
  serverDefault: ModelSelection | null,
): ModelSelection | null {
  if (pick) return modelSelection(providers, pick);
  return projectDefault ?? serverDefault ?? catalogDefault(providers);
}
