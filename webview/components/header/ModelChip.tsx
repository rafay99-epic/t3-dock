// The open thread's model in the header; opens the model picker. Picking applies right away: same
// provider updates the thread's model, another provider hands the conversation over (provider.switch).
import { useCallback, useState } from "react";
import type { ComposerModel, ThreadHeaderView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useStore } from "../../store.ts";
import { useModelCatalog } from "../composer/events.ts";
import { effortLabel } from "../composer/logic.ts";
import { ModelPicker } from "../composer/ModelPicker.tsx";
import { ProviderIcon } from "../icons.tsx";

/** Per thread, the last pick made here, so the chip can show its effort (the header doesn't carry it). */
const picks = new Map<string, ComposerModel>();

export function ModelChip({ header }: { header: ThreadHeaderView }) {
  useModelCatalog();
  const options = useStore((s) => s.models);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const model = header.model;
  if (!model) return null;

  const option = options.find((o) => o.instanceId === model.instanceId && o.model === model.model);
  const pick = picks.get(header.id);
  const effort = pick && pick.instanceId === model.instanceId && pick.model === model.model ? pick.effort : model.effort;
  const label = option?.label ?? model.label;

  return (
    <div className="model-chip">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={header.readOnly}
        title={option ? `${option.providerLabel} · ${label}` : label}
        onClick={() => setOpen((o) => !o)}
      >
        <ProviderIcon provider={option?.provider ?? model.provider} />
        <span>{label}</span>
        {effort ? <span className="effort">{effortLabel(effort)}</span> : null}
        <i className="codicon codicon-chevron-down" aria-hidden />
      </button>
      {open ? (
        <ModelPicker
          value={{ instanceId: model.instanceId, model: model.model, effort }}
          placement="below"
          onClose={close}
          onPick={(next) => {
            picks.set(header.id, next);
            send({ type: "setModel", model: next });
            setOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
