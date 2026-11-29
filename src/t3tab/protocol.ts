// Messages between the extension host and the T3 tab webview. The webview is a T3 client of its own
// (socket, RPC, uploads); the host hands it the credential and does what needs the editor.

/** Host -> webview. */
export type TabHostMessage =
  | {
      readonly type: "init";
      readonly baseUrl: string;
      readonly token: string;
      /** Folders open in the editor, so their projects sort first and new threads default to them. */
      readonly workspaceFolders: readonly string[];
      readonly threadId: string | null;
    }
  | { readonly type: "openThread"; readonly threadId: string }
  /** Start T3's new-thread draft (T3: New Thread). */
  | { readonly type: "newThread" }
  /** No token (never paired, or it was revoked): show the connect screen. */
  | { readonly type: "unpaired" };

/** Webview -> host. */
export type TabWebviewMessage =
  | { readonly type: "ready" }
  /** T3 refused the token; the host forgets it and asks to pair again. */
  | { readonly type: "authRejected" }
  | { readonly type: "connect" }
  /** An uncaught error in the tab, for the T3 Dock output log. */
  | { readonly type: "error"; readonly message: string }
  /** The project the tab shows, for the tab title. */
  | { readonly type: "project"; readonly title: string | null }
  /** The thread the tab shows, for the status bar timer and notification suppression. */
  | { readonly type: "focusThread"; readonly threadId: string | null }
  | { readonly type: "openFile"; readonly path: string; readonly line?: number }
  /** A unified patch the tab fetched from T3, to show in the editor's native diff views. */
  | {
      readonly type: "openDiff";
      readonly title: string;
      readonly patch: string;
      readonly workspaceRoot: string | null;
      /** One file of the patch; omitted opens every file in the multi-file diff editor. */
      readonly filePath?: string;
    };
