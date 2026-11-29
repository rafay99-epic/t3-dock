// "Send to several models": a model checklist for the composer. With two or more picked, the composer
// sends `{ type: "sendToModels", text, models: picked }` instead of its usual send; the host launches one
// thread per model (siblings titled "<prompt> · <model>", each in its own worktree) and opens the first.
import type { ModelPick } from "../../../src/panel/protocol.ts";
import { useStore } from "../../store.ts";
import { byProvider, modelKey } from "./agentFormat.ts";

export function SendToModels({ picked, onChange }: { picked: readonly ModelPick[]; onChange: (next: readonly ModelPick[]) => void }) {
  const catalog = useStore((s) => s.models);
  if (catalog.length === 0) return null;
  const selected = new Set(picked.map(modelKey));
  const toggle = (pick: ModelPick) => onChange(selected.has(modelKey(pick)) ? picked.filter((p) => modelKey(p) !== modelKey(pick)) : [...picked, pick]);
  return (
    <fieldset className="several-models">
      <legend>Send to several models{picked.length > 0 ? ` · ${picked.length}` : ""}</legend>
      {[...byProvider(catalog)].map(([provider, options]) => (
        <div key={provider} className="several-group">
          <span className="several-provider">{provider}</span>
          {options.map((m) => (
            <label key={modelKey(m)} className="several-option">
              <input type="checkbox" checked={selected.has(modelKey(m))} onChange={() => toggle({ instanceId: m.instanceId, model: m.model })} />
              {m.label}
            </label>
          ))}
        </div>
      ))}
    </fieldset>
  );
}
