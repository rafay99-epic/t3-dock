// Types shared by the extension host and the T3 tab's client (webview/app).

export type RunState = "idle" | "running" | "needs-input" | "failed";

export type ConnectionState =
  | { readonly kind: "unpaired" }
  | { readonly kind: "connecting" }
  | { readonly kind: "online" }
  | { readonly kind: "offline"; readonly message: string; readonly retryInSec: number };

/** How an approval is answered from an editor notification. */
export type ApprovalDecision = "accept" | "acceptForSession" | "acceptAlways" | "decline";
