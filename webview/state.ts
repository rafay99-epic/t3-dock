// Webview state: whatever the host last told us, folded from HostMessages.

import type { ConnectionState, HostMessage, LaunchOptions, ThreadView } from "../src/protocol.ts";

export interface AppState {
  readonly connection: ConnectionState;
  /** Bumped on every connection message so the offline countdown restarts even if values repeat. */
  readonly connectionSeq: number;
  /** `undefined` until the host sends the first thread message; `null` means the launch form. */
  readonly thread: ThreadView | null | undefined;
  readonly launchOptions: LaunchOptions | null;
  readonly follow: boolean;
  readonly error: string | null;
}

export type Action = HostMessage | { readonly type: "dismissError" };

export const initialState: AppState = {
  connection: { kind: "connecting" },
  connectionSeq: 0,
  thread: undefined,
  launchOptions: null,
  follow: false,
  error: null,
};

export function reduce(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "connection":
      return { ...state, connection: action.state, connectionSeq: state.connectionSeq + 1 };
    case "thread":
      return { ...state, thread: action.view };
    case "launchOptions":
      return { ...state, launchOptions: action.options };
    case "follow":
      return { ...state, follow: action.on };
    case "error":
      return { ...state, error: action.message };
    case "dismissError":
      return { ...state, error: null };
    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}

const HOST_TYPES: ReadonlySet<unknown> = new Set<HostMessage["type"]>(["connection", "thread", "launchOptions", "follow", "error"]);

/** The host is the only sender, so checking the tag is enough to keep stray messages out. */
export const isHostMessage = (data: unknown): data is HostMessage =>
  typeof data === "object" && data !== null && "type" in data && HOST_TYPES.has(data.type);
