// The T3 tab's Content-Security-Policy. Shared by the real tab (src/views/t3Tab.ts) and the live
// preview (test/live/preview.mjs), so a policy problem shows up in the preview too.

/** `assetSource` is the webview's cspSource; `serverUrl` is the T3 server the tab talks to directly. */
export function tabContentSecurityPolicy(input: { readonly nonce: string; readonly assetSource: string; readonly serverUrl: string }): string {
  const server = new URL(input.serverUrl);
  const socket = `${server.protocol === "https:" ? "wss:" : "ws:"}//${server.host}`;
  return [
    "default-src 'none'",
    // 'wasm-unsafe-eval' lets T3's @pierre/words compile its WebAssembly; JS eval stays blocked.
    `script-src 'nonce-${input.nonce}' 'wasm-unsafe-eval'`,
    `style-src ${input.assetSource} 'unsafe-inline'`,
    `font-src ${input.assetSource} data:`,
    `img-src ${input.assetSource} ${server.origin} data: blob:`,
    // The tab talks to T3 directly (T3 allows any origin), so its server is the only remote it may reach.
    `connect-src ${server.origin} ${socket}`,
  ].join("; ");
}
