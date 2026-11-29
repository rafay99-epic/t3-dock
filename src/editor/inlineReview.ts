// Inline Keep / Undo of agent edits. When a T3 turn in this window's projects ends, its recorded patch is
// fetched and each hunk in a workspace file is marked in open editors (added lines highlighted, removals
// flagged), with "Keep" and "Undo" CodeLens above it. Undo puts the hunk's original lines back through a
// WorkspaceEdit; Keep dismisses it. Each thread keeps only its latest turn. A hunk whose lines no longer
// match the file (you edited them) is hidden until they match again.
import * as path from "node:path";
import * as Effect from "effect/Effect";
import * as vscode from "vscode";
import type { T3Runtime } from "../runtime.ts";
import type { Session } from "../session.ts";
import type { ShellState, ThreadShell } from "../state/shell.ts";
import { parseUnifiedDiff, type Hunk } from "../views/patch.ts";
import { hunkMarks, locateHunk, toTextEdit, undoHunk, type HunkMarks } from "./hunks.ts";
import { endedRuns } from "./runs.ts";
import { turnPatches, type PatchSource } from "./turnDiff.ts";

interface ReviewHunk {
  readonly id: string;
  readonly threadId: string;
  readonly threadTitle: string;
  readonly uri: vscode.Uri;
  readonly hunk: Hunk;
  /** The turn created this file: Undo deletes it. */
  readonly created: boolean;
}

interface Located {
  readonly review: ReviewHunk;
  readonly at: number;
  readonly marks: HunkMarks;
}

const REFRESH_MS = 200;

const docLines = (doc: vscode.TextDocument) => Array.from({ length: doc.lineCount }, (_, i) => doc.lineAt(i).text);

export class InlineReview implements vscode.Disposable, vscode.CodeLensProvider {
  private readonly runtime: T3Runtime;
  private readonly session: Session;
  private readonly inScope: (thread: ThreadShell) => boolean;
  /** Pending hunks by document URI. */
  private readonly byFile = new Map<string, ReviewHunk[]>();
  /** The run each thread's review should show, so a slow fetch for an older turn is dropped. */
  private readonly wanted = new Map<string, string>();
  private readonly lenses = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.lenses.event;
  private readonly addedStyle = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor("diffEditor.insertedLineBackground"),
    overviewRulerColor: new vscode.ThemeColor("editorOverviewRuler.addedForeground"),
    overviewRulerLane: vscode.OverviewRulerLane.Left,
  });
  private readonly removedStyle = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    borderColor: new vscode.ThemeColor("editorOverviewRuler.deletedForeground"),
    borderStyle: "solid",
    borderWidth: "1px 0 0 0",
    overviewRulerColor: new vscode.ThemeColor("editorOverviewRuler.deletedForeground"),
    overviewRulerLane: vscode.OverviewRulerLane.Left,
  });
  private readonly subscriptions: vscode.Disposable[];
  private prev: ShellState;
  private counter = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(runtime: T3Runtime, session: Session, inScope: (thread: ThreadShell) => boolean) {
    this.runtime = runtime;
    this.session = session;
    this.inScope = inScope;
    this.prev = session.shell;
    this.subscriptions = [
      this.lenses,
      this.addedStyle,
      this.removedStyle,
      vscode.languages.registerCodeLensProvider({ scheme: "file" }, this),
      session.onDidChangeShell(() => this.onShell()),
      vscode.window.onDidChangeVisibleTextEditors(() => this.refresh()),
      vscode.window.onDidChangeActiveTextEditor(() => this.syncContext()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (this.byFile.has(e.document.uri.toString())) this.scheduleRefresh();
      }),
    ];
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.byFile.clear();
    void vscode.commands.executeCommand("setContext", "t3dock.reviewing", false);
    for (const d of this.subscriptions) d.dispose();
  }

  /** A run that just ended in one of this window's threads: review its edits. */
  private onShell(): void {
    const next = this.session.shell;
    for (const run of endedRuns(this.prev.threads, next.threads)) {
      const thread = next.threads.get(run.threadId);
      if (!thread || run.backgroundWake || !this.inScope(thread)) continue;
      this.wanted.set(run.threadId, run.runId);
      this.runtime.runFork(
        turnPatches(run.threadId, run.runId).pipe(
          Effect.tap((sources) =>
            Effect.sync(() => {
              if (this.wanted.get(run.threadId) === run.runId) this.setTurn(run.threadId, run.title, sources);
            }),
          ),
          Effect.catchCause((cause) => Effect.logWarning("Inline review: couldn't load the turn's changes", { threadId: run.threadId, runId: run.runId }, cause)),
        ),
      );
    }
    this.prev = next;
  }

  /** Replaces a thread's hunks with one turn's, for files inside the open workspace. */
  private setTurn(threadId: string, threadTitle: string, sources: readonly PatchSource[]): void {
    this.dropWhere((h) => h.threadId === threadId);
    for (const source of sources) {
      if (source.root === null) continue;
      for (const file of parseUnifiedDiff(source.patch)) {
        if (file.status === "D" || file.hunks.length === 0) continue;
        const uri = vscode.Uri.file(path.resolve(source.root, file.path));
        if (!vscode.workspace.getWorkspaceFolder(uri)) continue;
        const list = this.byFile.get(uri.toString()) ?? [];
        for (const hunk of file.hunks) list.push({ id: `h${++this.counter}`, threadId, threadTitle, uri, hunk, created: file.status === "A" });
        this.byFile.set(uri.toString(), list);
      }
    }
    this.refresh();
  }

  private dropWhere(test: (h: ReviewHunk) => boolean): void {
    for (const [key, list] of this.byFile) {
      const kept = list.filter((h) => !test(h));
      if (kept.length) this.byFile.set(key, kept);
      else this.byFile.delete(key);
    }
  }

  /** The document's pending hunks that still match it, in file order. */
  private locate(doc: vscode.TextDocument): Located[] {
    const list = this.byFile.get(doc.uri.toString());
    if (!list) return [];
    const lines = docLines(doc);
    const located: Located[] = [];
    for (const review of list) {
      const at = locateHunk(lines, review.hunk);
      if (at !== null) located.push({ review, at, marks: hunkMarks(at, review.hunk) });
    }
    return located.sort((a, b) => a.marks.first - b.marks.first);
  }

  provideCodeLenses(doc: vscode.TextDocument): vscode.CodeLens[] {
    return this.locate(doc).flatMap(({ review, marks }) => {
      const range = new vscode.Range(Math.min(marks.first, doc.lineCount - 1), 0, Math.min(marks.first, doc.lineCount - 1), 0);
      return [
        new vscode.CodeLens(range, { title: "$(check) Keep", tooltip: "Keep this change", command: "t3Dock.keepHunk", arguments: [review.id] }),
        new vscode.CodeLens(range, { title: "$(discard) Undo", tooltip: "Put the original lines back", command: "t3Dock.undoHunk", arguments: [review.id] }),
        new vscode.CodeLens(range, { title: review.threadTitle, tooltip: "Open the thread that made this change", command: "t3Dock.openThread", arguments: [review.threadId] }),
      ];
    });
  }

  private scheduleRefresh(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), REFRESH_MS);
  }

  /** Redraws decorations in visible editors and asks for fresh CodeLens. */
  private refresh(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      const located = this.locate(editor.document);
      const last = editor.document.lineCount - 1;
      const line = (n: number) => new vscode.Range(Math.min(n, last), 0, Math.min(n, last), 0);
      editor.setDecorations(
        this.addedStyle,
        located.flatMap((l) => l.marks.added.map(line)),
      );
      editor.setDecorations(
        this.removedStyle,
        located.flatMap((l) => l.marks.removed.map((r) => ({ range: line(r.line), hoverMessage: `T3 removed ${r.count} line${r.count === 1 ? "" : "s"} here` }))),
      );
    }
    this.lenses.fire();
    this.syncContext();
  }

  /** `t3dock.reviewing`: the active editor has changes to keep or undo (for keybindings). */
  private syncContext(): void {
    const doc = vscode.window.activeTextEditor?.document;
    void vscode.commands.executeCommand("setContext", "t3dock.reviewing", doc !== undefined && this.locate(doc).length > 0);
  }

  private find(id: string | undefined): ReviewHunk | undefined {
    if (id !== undefined) {
      for (const list of this.byFile.values()) {
        const found = list.find((h) => h.id === id);
        if (found) return found;
      }
      return undefined;
    }
    // From a keybinding: the hunk at the cursor, else the next one below it.
    const editor = vscode.window.activeTextEditor;
    if (!editor) return undefined;
    const cursor = editor.selection.active.line;
    const located = this.locate(editor.document);
    const end = (l: Located) => Math.max(l.marks.first, ...l.marks.added, ...l.marks.removed.map((r) => r.line));
    return (located.find((l) => l.marks.first <= cursor && cursor <= end(l)) ?? located.find((l) => l.marks.first >= cursor))?.review;
  }

  keep(id: string | undefined): void {
    const review = this.find(id);
    if (!review) return;
    this.dropWhere((h) => h.id === review.id);
    this.refresh();
  }

  keepAll(): void {
    this.byFile.clear();
    this.refresh();
  }

  async undo(id: string | undefined): Promise<void> {
    const review = this.find(id);
    if (!review) return;
    const doc = await vscode.workspace.openTextDocument(review.uri);
    const lines = docLines(doc);
    const edit = new vscode.WorkspaceEdit();
    if (review.created) {
      if (locateHunk(lines, review.hunk) === null) throw new Error("That file changed since T3 created it, so it can't be undone.");
      edit.deleteFile(review.uri, { ignoreIfNotExists: true });
    } else {
      const lineEdit = undoHunk(lines, review.hunk);
      if (!lineEdit) throw new Error("That change no longer matches the file, so it can't be undone.");
      const span = toTextEdit(lineEdit, doc.lineCount, (n) => doc.lineAt(n).text.length, doc.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n");
      edit.replace(review.uri, new vscode.Range(span.startLine, span.startChar, span.endLine, span.endChar), span.text);
    }
    // Save only what we changed: a file with your own unsaved edits stays unsaved.
    const wasDirty = doc.isDirty;
    if (!(await vscode.workspace.applyEdit(edit))) throw new Error("The editor refused the undo.");
    if (!review.created && !wasDirty) await doc.save();
    this.dropWhere((h) => h.id === review.id || (review.created && h.uri.toString() === review.uri.toString()));
    this.refresh();
  }
}
