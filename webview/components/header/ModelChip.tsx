// The open thread's model, in the thread composer's footer (and disabled in the read-only note); opens the
// model picker. Picking applies right away: same provider updates the thread's model, another provider
// hands the conversation over (provider.switch).
import type { ComposerModel, ThreadHeaderView } from "../../../src/panel/protocol.ts";
import { send } from "../../bridge.ts";
import { useModelCatalog } from "../composer/events.ts";
import { ModelButton } from "../composer/ModelPicker.tsx";

/** Per thread, the last pick made here, so the chip can show its effort (the header doesn't carry it). */
const picks = new Map<string, ComposerModel>();

export function ModelChip({ header }: { header: ThreadHeaderView }) {
  useModelCatalog();
  const model = header.model;
  if (!model) return null;

  const pick = picks.get(header.id);
  const effort = pick && pick.instanceId === model.instanceId && pick.model === model.model ? pick.effort : model.effort;

  return (
    <ModelButton
      value={{ instanceId: model.instanceId, model: model.model, effort }}
      fallback={model}
      placement="above"
      disabled={header.readOnly}
      onPick={(next) => {
        picks.set(header.id, next);
        send({ type: "setModel", model: next });
      }}
    />
  );
}
