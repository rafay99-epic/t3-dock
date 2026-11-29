export type RunState = "idle" | "running" | "needs-input" | "failed";

export type ConnectionState =
  | { readonly kind: "unpaired" }
  | { readonly kind: "connecting" }
  | { readonly kind: "online" }
  | { readonly kind: "offline"; readonly message: string; readonly retryInSec: number };

export type ApprovalDecision = "accept" | "acceptForSession" | "acceptAlways" | "decline";
