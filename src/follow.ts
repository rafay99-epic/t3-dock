import * as vscode from "vscode";

const IGNORED = /[\\/](node_modules|\.git|dist|build|out|\.next|\.turbo|\.expo|coverage|_generated|\.DS_Store)([\\/]|$)/;
const MAX_BYTES = 1_000_000;
const HIGHLIGHT_MS = 2500;
/** After the user types or clicks in an editor, hold agent edits back for this long. */
const USER_IDLE_MS = 4000;

/**
 * Follow mode: when a workspace file changes on disk (the agent wrote it), open it
 * without stealing focus, scroll to the changed lines and flash them. Edits saved
 * from the editor itself and changes while no T3 turn is running (formatters, git, builds) are
 * skipped; while you're typing, the latest change waits until you pause.
 */
export function startFollow(targetColumn: () => vscode.ViewColumn, agentActive: () => boolean): vscode.Disposable {
  const snapshots = new Map<string, string>();
  const savedByEditor = new Map<string, number>();
  let lastUserActivity = 0;
  let pending: vscode.Uri | undefined;
  let timer: NodeJS.Timeout | undefined;

  const decoration = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor("diffEditor.insertedLineBackground"),
    overviewRulerColor: new vscode.ThemeColor("editorOverviewRuler.addedForeground"),
    overviewRulerLane: vscode.OverviewRulerLane.Left,
  });

  const remember = (doc: vscode.TextDocument) => {
    if (doc.uri.scheme === "file") snapshots.set(doc.uri.fsPath, doc.getText());
  };
  vscode.workspace.textDocuments.forEach(remember);

  const show = async (uri: vscode.Uri) => {
    // While you're typing, hold the change and show the latest one once you pause.
    const idleIn = USER_IDLE_MS - (Date.now() - lastUserActivity);
    if (idleIn > 0) {
      clearTimeout(timer);
      timer = setTimeout(() => pending && void show(pending), idleIn);
      return;
    }
    const bytes = await vscode.workspace.fs.readFile(uri).then(
      (b) => b,
      () => undefined,
    );
    if (!bytes || bytes.byteLength > MAX_BYTES || bytes.includes(0)) return;
    const text = new TextDecoder().decode(bytes);
    const before = snapshots.get(uri.fsPath);
    snapshots.set(uri.fsPath, text);
    if (before === text) return;

    const editor = await vscode.window.showTextDocument(uri, {
      viewColumn: targetColumn(),
      preserveFocus: true,
      preview: true,
    });
    const lines = before === undefined ? undefined : changedLines(before, text);
    if (!lines) return;
    const range = new vscode.Range(lines.start, 0, lines.end, 0);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    editor.setDecorations(decoration, [range]);
    setTimeout(() => editor.setDecorations(decoration, []), HIGHLIGHT_MS);
  };

  // Agents write many files in a burst; only follow the last one.
  const onDiskChange = (uri: vscode.Uri) => {
    if (IGNORED.test(uri.fsPath) || !agentActive()) return;
    const saved = savedByEditor.get(uri.fsPath);
    if (saved && Date.now() - saved < 1500) return;
    pending = uri;
    clearTimeout(timer);
    timer = setTimeout(() => pending && void show(pending), 150);
  };

  const watcher = vscode.workspace.createFileSystemWatcher("**/*");
  return vscode.Disposable.from(
    watcher,
    decoration,
    watcher.onDidChange(onDiskChange),
    watcher.onDidCreate(onDiskChange),
    vscode.workspace.onDidOpenTextDocument(remember),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      savedByEditor.set(doc.uri.fsPath, Date.now());
      remember(doc);
    }),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (e.kind === vscode.TextEditorSelectionChangeKind.Keyboard || e.kind === vscode.TextEditorSelectionChangeKind.Mouse) {
        lastUserActivity = Date.now();
      }
    }),
    { dispose: () => clearTimeout(timer) },
  );
}

/** First and last changed line in `after`, by trimming the common prefix and suffix. */
export function changedLines(before: string, after: string): { start: number; end: number } {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }
  // Pure deletion: point at the line where content was removed.
  const clampedStart = Math.min(start, b.length - 1);
  return { start: clampedStart, end: Math.max(clampedStart, endB) };
}
