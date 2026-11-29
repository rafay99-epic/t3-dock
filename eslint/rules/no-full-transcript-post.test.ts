import rule from "./no-full-transcript-post.ts";
import { syntaxTester } from "../tester.ts";

syntaxTester.run("no-full-transcript-post", rule, {
  valid: [
    // The provider's shape: destructured from diffRows, then posted.
    `const { patch, next } = diffRows(snapshot, transcriptRows(p)); post({ type: "rows", threadId, patch });`,
    `const result = diffRows(snapshot, rows); view.webview.postMessage({ type: "rows", threadId, patch: result.patch });`,
    `post({ type: "rows", threadId, patch: diffRows(snapshot, rows).patch });`,
    // Building rows to diff is fine; only posting them is not.
    `const rows = transcriptRows(projection); const { patch } = diffRows(prev, rows);`,
    `post({ type: "threads", rows });`,
  ],
  invalid: [
    { code: `post({ type: "rows", threadId, patch: { upsert: rows, remove: [], order: null } });`, errors: [{ messageId: "notDiffed" }] },
    { code: `const patch = { upsert: transcriptRows(p), remove: [], order: null }; post({ type: "rows", threadId, patch });`, errors: [{ messageId: "notDiffed" }] },
    { code: `postMessage({ type: "rows", threadId, rows });`, errors: [{ messageId: "notDiffed" }] },
    { code: `view.webview.postMessage({ type: "transcript", rows: transcriptRows(projection) });`, errors: [{ messageId: "fullList" }] },
  ],
});
