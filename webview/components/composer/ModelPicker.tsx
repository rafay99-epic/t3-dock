// The model picker: the server's catalog grouped by provider, a filter, and the effort control for the
// chosen model when it has one. Opens from the header's model chip and the new-thread composer.
import { useEffect, useRef, useState } from "react";
import type { ComposerModel, ModelOptionView } from "../../../src/panel/protocol.ts";
import { useStore } from "../../store.ts";
import { effortLabel } from "./logic.ts";

/** A provider's mark by driver kind: small SVGs for Claude and Codex, codicons for the rest. */
export function ProviderIcon({ provider }: { provider: string }) {
  if (provider === "claudeAgent") {
    return (
      <svg className="provider-icon" viewBox="0 0 16 16" aria-hidden>
        <path d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (provider === "codex") {
    return (
      <svg className="provider-icon" viewBox="0 0 16 16" aria-hidden>
        <path d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <circle cx="8" cy="8" r="1.8" fill="currentColor" />
      </svg>
    );
  }
  const codicon = provider === "opencode" ? "terminal" : provider === "cursor" ? "inspect" : "hubot";
  return <i className={`codicon codicon-${codicon} provider-icon`} aria-hidden />;
}

/** Options grouped by provider instance, in catalog order. */
function groups(options: readonly ModelOptionView[]) {
  const byInstance = new Map<string, { label: string; provider: string; options: ModelOptionView[] }>();
  for (const o of options) {
    const group = byInstance.get(o.instanceId) ?? { label: o.providerLabel, provider: o.provider, options: [] };
    group.options.push(o);
    byInstance.set(o.instanceId, group);
  }
  return [...byInstance.entries()];
}

export function ModelPicker(props: { value: ComposerModel | null; placement: "above" | "below"; onPick: (model: ComposerModel) => void; onClose: () => void }) {
  const options = useStore((s) => s.models);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const filter = useRef<HTMLInputElement>(null);
  const { onClose } = props;

  // Close on a click outside or Escape.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (e.target instanceof Node && !root.current?.contains(e.target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Opening the picker is a request to choose: focus the filter and start at the current model, which
  // may sit below a long provider group.
  useEffect(() => {
    filter.current?.focus();
    root.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, []);

  const q = query.trim().toLowerCase();
  const visible = q ? options.filter((o) => `${o.label} ${o.providerLabel} ${o.model}`.toLowerCase().includes(q)) : options;
  const current = options.find((o) => o.instanceId === props.value?.instanceId && o.model === props.value?.model);
  const currentEffort = props.value?.effort ?? current?.effort ?? null;

  /** Keeps the chosen effort when the new model offers it; otherwise the model's default. */
  const pickModel = (o: ModelOptionView) => props.onPick({ instanceId: o.instanceId, model: o.model, effort: currentEffort !== null && o.efforts.includes(currentEffort) ? currentEffort : null });

  return (
    <div ref={root} className={`model-picker ${props.placement}`}>
      <input
        className="model-filter"
        type="search"
        placeholder="Filter models"
        aria-label="Filter models"
        ref={filter}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          const [first] = visible;
          if (e.key === "Enter" && first) pickModel(first);
        }}
      />
      <div className="model-list" role="listbox" aria-label="Models">
        {options.length === 0 ? <p className="model-empty">Loading models...</p> : visible.length === 0 ? <p className="model-empty">No models match.</p> : null}
        {groups(visible).map(([instanceId, group]) => (
          <div key={instanceId} role="group" aria-label={group.label}>
            <div className="model-group">
              <ProviderIcon provider={group.provider} />
              <span>{group.label}</span>
            </div>
            {group.options.map((o) => {
              const selected = o === current;
              return (
                <button key={o.model} type="button" role="option" aria-selected={selected} className={selected ? "selected" : undefined} onClick={() => pickModel(o)}>
                  <span>{o.label}</span>
                  {selected ? <i className="codicon codicon-check" aria-hidden /> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {current && current.efforts.length > 0 ? (
        <div className="model-effort" role="radiogroup" aria-label="Effort">
          <span>Effort</span>
          {current.efforts.map((effort) => (
            <button
              key={effort}
              type="button"
              role="radio"
              aria-checked={effort === currentEffort}
              className={effort === currentEffort ? "selected" : undefined}
              onClick={() => props.onPick({ instanceId: current.instanceId, model: current.model, effort })}
            >
              {effortLabel(effort)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
