// Panel intents for the reading features. Return null for intents this module doesn't handle.
import type * as Effect from "effect/Effect";
import type { PanelIntent } from "../protocol.ts";
import type { PanelContext } from "../intents.ts";
import type { Connection } from "../../t3/connection.ts";
import type { Threads } from "../../t3/threads.ts";
import type { Shell } from "../../t3/shell.ts";

export function readingIntent(_intent: PanelIntent, _ctx: PanelContext): Effect.Effect<void, unknown, Connection | Threads | Shell> | null {
  return null;
}
