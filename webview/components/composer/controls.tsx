import type { ReactNode } from "react";
import type { RuntimeModeValue } from "../../../src/panel/protocol.ts";
import { RUNTIME_MODES } from "./logic.ts";

export function SelectChevron({ children }: { children: ReactNode }) {
  return (
    <span className="composer-select-wrap">
      {children}
      <i className="codicon codicon-chevron-down" aria-hidden />
    </span>
  );
}

export function RuntimeModeSelect({ value, onChange }: { value: string; onChange: (mode: RuntimeModeValue) => void }) {
  const known = RUNTIME_MODES.find((m) => m.value === value);
  return (
    <SelectChevron>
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
    </SelectChevron>
  );
}

export function PlanToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`composer-toggle${on ? " on" : ""}`} aria-pressed={on} aria-label="Plan" title={on ? "Plan mode is on" : "Plan first"} onClick={onToggle}>
      <i className="codicon codicon-notebook" aria-hidden />
      <span className="label">Plan</span>
    </button>
  );
}
