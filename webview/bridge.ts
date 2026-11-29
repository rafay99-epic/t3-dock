// The panel's link to the extension host: send intents, receive view-model messages.
import type { HostToPanel, PanelIntent } from "../src/panel/protocol.ts";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();

export function send(intent: PanelIntent): void {
  api.postMessage(intent);
}

export function onHostMessage(handler: (message: HostToPanel) => void): () => void {
  const listener = (event: MessageEvent<HostToPanel>) => handler(event.data);
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}
