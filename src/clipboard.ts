import * as vscode from "vscode";
import { execFile } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

/** Messages from media/bridge.js, relayed by the webview. */
export type BridgeMessage = { t3dock: true; type: "copy"; text: string } | { t3dock: true; type: "paste" };

/** Wires a panel's webview to the system clipboard for the injected bridge. */
export function bridgeClipboard(webview: vscode.Webview): vscode.Disposable {
  return webview.onDidReceiveMessage(async (msg: BridgeMessage) => {
    if (msg?.t3dock !== true) return;
    if (msg.type === "copy") return vscode.env.clipboard.writeText(msg.text);
    const text = await vscode.env.clipboard.readText();
    const image = text ? undefined : await readClipboardPng();
    void webview.postMessage({ t3dock: true, type: "paste", text, image });
  });
}

/** VS Code's clipboard API is text-only; on macOS pull a PNG (e.g. a screenshot) via AppleScript. */
async function readClipboardPng(): Promise<string | undefined> {
  if (process.platform !== "darwin") return undefined;
  const file = join(tmpdir(), `t3dock-paste-${process.pid}.png`);
  try {
    await promisify(execFile)(
      "osascript",
      [
        "-e", "set d to (the clipboard as «class PNGf»)",
        "-e", `set f to open for access (POSIX file "${file}") with write permission`,
        "-e", "set eof f to 0",
        "-e", "write d to f",
        "-e", "close access f",
      ],
      { timeout: 5000 },
    );
    return (await readFile(file)).toString("base64");
  } catch {
    return undefined; // no image on the clipboard
  } finally {
    await rm(file, { force: true });
  }
}
