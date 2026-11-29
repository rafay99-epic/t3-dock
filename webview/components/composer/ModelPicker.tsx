// The model picker: the server's catalog grouped by provider, a filter, and the effort control for the
// chosen model when it has one. ModelButton is the chip that opens it, in both composers' footers.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ComposerModel, ModelOptionView } from "../../../src/panel/protocol.ts";
import { useStore } from "../../store.ts";
import { effortLabel, listMove } from "./logic.ts";
import { ProviderIcon } from "../icons.tsx";

type Placement = "above" | "below";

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

/**
 * A model chip that opens the picker, anchored to the composer box. Shows the provider mark, the model and
 * its effort; `fallback` names what the host will use until the value matches a catalog entry.
 */
export function ModelButton(props: {
  value: ComposerModel | null;
  fallback: { readonly label: string; readonly provider?: string };
  placement: Placement;
  disabled?: boolean;
  onPick: (model: ComposerModel) => void;
}) {
  const options = useStore((s) => s.models);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { value } = props;
  const option = value ? options.find((o) => o.instanceId === value.instanceId && o.model === value.model) : undefined;
  const label = option?.label ?? props.fallback.label;
  const provider = option?.provider ?? props.fallback.provider;
  const effort = value?.effort ? effortLabel(value.effort) : null;
  const title = [option?.providerLabel, label, effort].filter(Boolean).join(" · ");
  return (
    <span className="model-chip">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={props.disabled}
        title={title}
        // The name can hide in a narrow box (icon only), so the accessible name doesn't rely on it.
        aria-label={`Model: ${title}`}
        // Keep focus where it is (the picker's filter once open), and since the picker closes on any mousedown
        // outside it, keep that from reopening it on the click that follows.
        onMouseDown={(e) => {
          e.preventDefault();
          if (open) e.stopPropagation();
        }}
        onClick={() => setOpen((o) => !o)}
      >
        {provider ? <ProviderIcon provider={provider} /> : null}
        <span className="name">{label}</span>
        {effort ? <span className="effort">{effort}</span> : null}
        {props.disabled ? null : <i className="codicon codicon-chevron-down" aria-hidden />}
      </button>
      {open ? (
        <ModelPicker
          value={value}
          placement={props.placement}
          onClose={close}
          onPick={(next) => {
            props.onPick(next);
            setOpen(false);
          }}
        />
      ) : null}
    </span>
  );
}

export function ModelPicker(props: { value: ComposerModel | null; placement: Placement; onPick: (model: ComposerModel) => void; onClose: () => void }) {
  const options = useStore((s) => s.models);
  const [query, setQuery] = useState("");
  /** The keyboard's row in `flat`; null until the first move, which starts at the current model. */
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const filter = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const optionId = (i: number) => `${baseId}-${i}`;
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

  // Opening the picker is a request to choose: focus the filter once the opening click has settled (the
  // chip's mousedown doesn't take focus, so nothing moves it back).
  useEffect(() => {
    const frame = requestAnimationFrame(() => filter.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  const q = query.trim().toLowerCase();
  const visible = q ? options.filter((o) => `${o.label} ${o.providerLabel} ${o.model}`.toLowerCase().includes(q)) : options;
  const grouped = groups(visible);
  const flat = grouped.flatMap(([, group]) => group.options);
  /** Where each group's rows start in `flat`, for option ids and the active row. */
  const starts = grouped.map((_, g) => grouped.slice(0, g).reduce((n, [, group]) => n + group.options.length, 0));
  const current = options.find((o) => o.instanceId === props.value?.instanceId && o.model === props.value?.model);
  const currentEffort = props.value?.effort ?? current?.effort ?? null;
  const active = Math.min(activeIndex ?? (current ? Math.max(0, flat.indexOf(current)) : 0), flat.length - 1);

  // Keep the active row in view (on open that's the current model, which may sit below a long group).
  useEffect(() => {
    if (active >= 0) document.getElementById(`${baseId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, baseId]);

  /** Keeps the chosen effort when the new model offers it; otherwise the model's default. */
  const pickModel = (o: ModelOptionView) => props.onPick({ instanceId: o.instanceId, model: o.model, effort: currentEffort !== null && o.efforts.includes(currentEffort) ? currentEffort : null });

  return (
    <div ref={root} className={`model-picker ${props.placement}`}>
      <input
        className="model-filter"
        type="search"
        role="combobox"
        aria-expanded
        aria-controls={`${baseId}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? optionId(active) : undefined}
        placeholder="Filter models"
        aria-label="Filter models"
        ref={filter}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
        }}
        onKeyDown={(e) => {
          const next = listMove(e.key, Math.max(active, 0), flat.length);
          if (next !== null) {
            e.preventDefault();
            setActiveIndex(next);
            return;
          }
          const picked = flat[active];
          if (e.key === "Enter" && picked) {
            e.preventDefault();
            pickModel(picked);
          }
        }}
      />
      <div className="model-list" id={`${baseId}-list`} role="listbox" aria-label="Models">
        {options.length === 0 ? <p className="model-empty">Loading models...</p> : visible.length === 0 ? <p className="model-empty">No models match.</p> : null}
        {grouped.map(([instanceId, group], g) => (
          <div key={instanceId} role="group" aria-label={group.label}>
            <div className="model-group" aria-hidden>
              <ProviderIcon provider={group.provider} />
              <span>{group.label}</span>
            </div>
            {group.options.map((o, j) => {
              const i = (starts[g] ?? 0) + j;
              const selected = o === current;
              return (
                <button
                  key={o.model}
                  id={optionId(i)}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  className={[i === active && "active", selected && "selected"].filter(Boolean).join(" ") || undefined}
                  onMouseEnter={() => setActiveIndex(i)}
                  onClick={() => pickModel(o)}
                >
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
