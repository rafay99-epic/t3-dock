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

export function useComposerEvents(listener: (event: ComposerEvent) => void): void {
  const onEvent = useEffectEvent(listener);
  useEffect(() => {
    const l = (event: ComposerEvent) => onEvent(event);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
}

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
export function useModelCatalog(): void {
  useEffect(() => {
    if (watching) return;
    watching = true;
    send({ type: "watchModels" });
  }, []);
}
