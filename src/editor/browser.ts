// Links from the panel: local dev servers open in the editor's Simple Browser (T3's preview browser,
// natively), everything else in the system browser. Only http(s) URLs are opened.
import * as vscode from "vscode";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]"]);

/** True for http(s) URLs on this machine (localhost, 127.0.0.1, *.localhost). */
export function isLocalUrl(url: URL): boolean {
  return LOCAL_HOSTS.has(url.hostname) || url.hostname.endsWith(".localhost");
}

export async function openUrl(raw: string): Promise<void> {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) throw new Error(`Not a web link: ${raw}`);
  if (isLocalUrl(url)) {
    try {
      await vscode.commands.executeCommand("simpleBrowser.show", url.toString());
      return;
    } catch {
      // No Simple Browser (disabled or not shipped): fall through to the system browser.
    }
  }
  await vscode.env.openExternal(vscode.Uri.parse(url.toString()));
}
