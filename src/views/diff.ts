// Opens T3 changes in the editor's own diff views. The right side is the real workspace file
// whenever the patch reverse-applies cleanly, so you can keep editing from the diff.
import * as path from "node:path";
import * as vscode from "vscode";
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

/**
 * Opens a unified patch from T3 (getTurnDiff / getFullThreadDiff, fetched by the tab) in the editor's
 * diff views: one file with `filePath`, otherwise every file in the multi-file diff editor.
 */
export async function openPatch(
  docs: DiffDocuments,
  input: { readonly title: string; readonly patch: string; readonly workspaceRoot: string | null; readonly filePath?: string | undefined },
): Promise<void> {
  const root = input.workspaceRoot;
  const patches = parseUnifiedDiff(input.patch);
  if (input.filePath !== undefined) {
    const relative = root && path.isAbsolute(input.filePath) ? path.relative(root, input.filePath) : input.filePath;
    const patch = findFilePatch(patches, relative);
    if (!patch) {
      void vscode.window.showInformationMessage(`T3 has no recorded change for ${relative}.`);
      return;
    }
    const [left, right] = await sides(docs, root, patch);
    await vscode.commands.executeCommand("vscode.diff", left, right, `${path.basename(patch.path)} (T3 changes)`);
    return;
  }
  if (!patches.length) {
    void vscode.window.showInformationMessage("No changes recorded for this thread yet.");
    return;
  }
  const entries = await Promise.all(
    patches.map(async (p) => {
      const [left, right] = await sides(docs, root, p);
      return [right, left, right] as const;
    }),
  );
  await showChanges(`${input.title} (${patches.length} files)`, entries);
}

/** Opens several patches (a thread folder plus other tracked repositories) as one multi-file diff. */
export async function openPatchSources(docs: DiffDocuments, title: string, sources: readonly { readonly patch: string; readonly root: string | null }[]): Promise<void> {
  const files = sources.flatMap((s) => parseUnifiedDiff(s.patch).map((patch) => ({ patch, root: s.root })));
  if (!files.length) {
    void vscode.window.showInformationMessage("No changes recorded for this thread yet.");
    return;
  }
  const entries = await Promise.all(
    files.map(async ({ patch, root }) => {
      const [left, right] = await sides(docs, root, patch);
      return [right, left, right] as const;
    }),
  );
  await showChanges(`${title} (${files.length} files)`, entries);
}

async function showChanges(title: string, entries: readonly (readonly [vscode.Uri, vscode.Uri, vscode.Uri])[]): Promise<void> {
  try {
    await vscode.commands.executeCommand("vscode.changes", title, entries);
  } catch {
    // Editors without the multi-diff editor: open the first file.
    const first = entries[0];
    if (first) await vscode.commands.executeCommand("vscode.diff", first[1], first[2], title);
  }
}
