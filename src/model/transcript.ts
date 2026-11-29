// T3 turn items -> our transcript rows (src/panel/protocol.ts TranscriptRow). Our own rules, written for
// a narrow sidebar; T3 web is the reference for what matters, not for how. Pure; tested over real
// thread snapshots in test/transcript.test.ts.
import * as DateTime from "effect/DateTime";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import type { TranscriptRow } from "../panel/protocol.ts";

type ProjectedItem = OrchestrationV2ThreadProjection["visibleTurnItems"][number];

const at = (item: ProjectedItem["item"]) => DateTime.toEpochMillis(item.startedAt ?? item.updatedAt);

/** Rows for a thread's visible turn items, in order. */
export function transcriptRows(projection: OrchestrationV2ThreadProjection): TranscriptRow[] {
  const rows: TranscriptRow[] = [];
  for (const projected of projection.visibleTurnItems) {
    const item = projected.item;
    switch (item.type) {
      case "user_message":
        rows.push({ kind: "user", id: item.id, at: at(item), text: item.text, attachments: [], contexts: [], steer: false });
        break;
      case "assistant_message":
        rows.push({ kind: "assistant", id: item.id, at: at(item), markdown: item.text, streaming: item.streaming });
        break;
      default:
        rows.push({ kind: "unknown", id: item.id, at: at(item), itemType: item.type });
    }
  }
  return rows;
}
