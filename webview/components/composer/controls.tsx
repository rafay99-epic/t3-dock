// Footer controls both composers share: the permission mode select and the plan toggle.
import type { RuntimeModeValue } from "../../../src/panel/protocol.ts";
import { RUNTIME_MODES } from "./logic.ts";

/** Permission mode, with T3's modes under friendly labels. An unknown mode from a newer server still shows. */
export function RuntimeModeSelect({ value, onChange }: { value: string; onChange: (mode: RuntimeModeValue) => void }) {
  const known = RUNTIME_MODES.find((m) => m.value === value);
  return (
    <select
      className="composer-select"
      aria-label="Permissions"
      title={known?.title}
      value={value}
      onChange={(e) => {
        const mode = RUNTIME_MODES.find((m) => m.value === e.target.value);
        if (mode) onChange(mode.value);
      }}
    >
      {known ? null : <option value={value}>{value}</option>}
      {RUNTIME_MODES.map((m) => (
        <option key={m.value} value={m.value}>
          {m.label}
        </option>
      ))}
    </select>
  );
}

/** Plan mode: the agent plans first and shows the plan as a card to accept. */
export function PlanToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`composer-toggle${on ? " on" : ""}`} aria-pressed={on} title={on ? "Plan mode is on" : "Plan first"} onClick={onToggle}>
      <i className="codicon codicon-checklist" aria-hidden />
      <span>Plan</span>
    </button>
  );
}
