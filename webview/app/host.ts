// The bridge to the extension host (VS Code webview API).
import type { TabHostMessage, TabWebviewMessage } from "../../src/t3tab/protocol.ts";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();

export function toHost(message: TabWebviewMessage): void {
  api.postMessage(message);
}

export function onHost(handler: (message: TabHostMessage) => void): () => void {
  const listener = (event: MessageEvent<TabHostMessage>) => handler(event.data);
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}
