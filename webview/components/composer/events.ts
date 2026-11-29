// The composer's side channel from the host (`composer` messages): upload progress, editor context, send
// results and new-thread defaults. Kept here so the shared store stays untouched by this feature.
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { ComposerEvent } from "../../../src/panel/protocol.ts";
import { onHostMessage, send } from "../../bridge.ts";

type Defaults = Extract<ComposerEvent, { kind: "defaults" }>;

const listeners = new Set<(event: ComposerEvent) => void>();
const defaultsListeners = new Set<() => void>();
let defaults: Defaults | null = null;

onHostMessage((message) => {
  if (message.type !== "composer") return;
  const { event } = message;
  if (event.kind === "defaults") {
    defaults = event;
    for (const l of defaultsListeners) l();
  }
  for (const l of listeners) l(event);
});

/** Calls `listener` for every composer event while mounted (always the latest listener). */
export function useComposerEvents(listener: (event: ComposerEvent) => void): void {
  const onEvent = useEffectEvent(listener);
  useEffect(() => {
    const l = (event: ComposerEvent) => onEvent(event);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
}

/** New-thread defaults (model, permission mode), once the host has sent them. */
export function useDefaults(): Defaults | null {
  return useSyncExternalStore(
    (l) => {
      defaultsListeners.add(l);
      return () => void defaultsListeners.delete(l);
    },
    () => defaults,
  );
}

let watching = false;
/** Asks the host for the model catalog feed, once per panel load. */
export function useModelCatalog(): void {
  useEffect(() => {
    if (watching) return;
    watching = true;
    send({ type: "watchModels" });
  }, []);
}
