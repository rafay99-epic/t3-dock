// Opens T3 changes in the editor's own diff views. The right side is the real workspace file
// whenever the patch reverse-applies cleanly, so you can keep editing from the diff.
import * as path from "node:path";
import * as vscode from "vscode";
import type { Session } from "../session.ts";
import { findFilePatch, hunkSides, parseUnifiedDiff, reconstructBefore, type FilePatch } from "./patch.ts";

const SCHEME = "t3dock-diff";

/** In-memory documents for the "before" sides (and fallback "after" sides). */
export class DiffDocuments implements vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly docs = new Map<string, string>();
  private readonly registration = vscode.workspace.registerTextDocumentContentProvider(SCHEME, this);
  private counter = 0;

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.docs.get(uri.toString()) ?? "";
  }

  /** Stores content under a unique URI whose path ends in the file name, so syntax highlighting works. */
  put(filePath: string, side: "before" | "after", content: string): vscode.Uri {
    const uri = vscode.Uri.from({ scheme: SCHEME, path: `/${++this.counter}/${side}/${filePath}` });
    this.docs.set(uri.toString(), content);
    return uri;
  }

  dispose(): void {
    this.registration.dispose();
    this.docs.clear();
  }
}

function workspaceRoot(session: Session, threadId: string): string | null {
  const thread = session.thread(threadId);
  if (!thread) return null;
  return thread.worktreePath ?? session.shell.projects.get(thread.projectId)?.workspaceRoot ?? null;
}

async function readText(uri: vscode.Uri): Promise<string | null> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
  } catch {
    return null;
  }
}

/** [original, modified] for one patched file: real file on the right when possible. */
async function sides(docs: DiffDocuments, root: string | null, patch: FilePatch): Promise<[vscode.Uri, vscode.Uri]> {
  const fileUri = root ? vscode.Uri.file(path.join(root, patch.path)) : null;
  const current = fileUri && patch.status !== "D" ? await readText(fileUri) : null;
  if (fileUri && current !== null) {
    const before = reconstructBefore(current, patch);
    if (before !== null) return [docs.put(patch.path, "before", before), fileUri];
  }
  const fallback = hunkSides(patch);
  return [docs.put(patch.path, "before", fallback.before), docs.put(patch.path, "after", fallback.after)];
}

/** Opens one file_change turn item from the chat. */
export async function openFileChange(session: Session, docs: DiffDocuments, threadId: string, item: { fileName: string; diffStr?: string | undefined; oldStr?: string | undefined; newStr?: string | undefined }): Promise<void> {
  const root = workspaceRoot(session, threadId);
  const relative = root && path.isAbsolute(item.fileName) ? path.relative(root, item.fileName) : item.fileName;
  let patch: FilePatch | undefined;
  if (item.diffStr) {
    const text = item.diffStr.includes("diff --git") ? item.diffStr : `diff --git a/${relative} b/${relative}\n${item.diffStr}`;
    patch = findFilePatch(parseUnifiedDiff(text), relative) ?? parseUnifiedDiff(text)[0];
  }
  if (!patch && item.oldStr !== undefined && item.newStr !== undefined) {
    const left = docs.put(relative, "before", item.oldStr);
    const right = docs.put(relative, "after", item.newStr);
    await vscode.commands.executeCommand("vscode.diff", left, right, `${path.basename(relative)} (agent edit)`);
    return;
  }
  if (!patch) patch = findFilePatch(parseUnifiedDiff(await session.diff(threadId, "thread")), relative);
  if (!patch) {
    void vscode.window.showInformationMessage(`T3 has no recorded change for ${relative}.`);
    return;
  }
  const [left, right] = await sides(docs, root, patch);
  await vscode.commands.executeCommand("vscode.diff", left, right, `${path.basename(patch.path)} (T3 changes)`);
}

/** Opens every file the thread changed in the multi-file diff editor. */
export async function openThreadChanges(session: Session, docs: DiffDocuments, threadId: string): Promise<void> {
  const patches = parseUnifiedDiff(await session.diff(threadId, "thread"));
  if (!patches.length) {
    void vscode.window.showInformationMessage("No changes recorded for this thread yet.");
    return;
  }
  const root = workspaceRoot(session, threadId);
  const entries = await Promise.all(
    patches.map(async (p) => {
      const [left, right] = await sides(docs, root, p);
      return [right, left, right] as const;
    }),
  );
  const title = `T3: ${session.thread(threadId)?.title ?? "thread"} (${patches.length} files)`;
  try {
    await vscode.commands.executeCommand("vscode.changes", title, entries);
  } catch {
    // Editors without the multi-diff editor: open the first file.
    const first = entries[0];
    if (first) await vscode.commands.executeCommand("vscode.diff", first[1], first[2], title);
  }
}
