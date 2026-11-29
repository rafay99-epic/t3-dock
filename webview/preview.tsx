// Dev preview: renders the real App and feeds it mock HostMessages once it posts "ready".
// Pick a screen with ?s=running|approval|offline|new|loading|unpaired (default running), and
// optionally a panel width with ?w=320.
// Build: see the comment in preview.html.

import type { ChatItem, HostMessage, LaunchOptions, ThreadView } from "../src/protocol.ts";
import "./main.tsx";

const now = Date.now();

const everyKind: readonly ChatItem[] = [
  { kind: "user", id: "u1", text: "Port the pairing flow from the spike into the extension and keep the token in secret storage.", files: ["src/statusBar.ts", "spike/connect.ts"] },
  { kind: "reasoning", id: "r1", text: "The spike stores the token in a JSON file. SecretStorage is the right home in the extension.", streaming: false, seconds: 8 },
  {
    kind: "assistant",
    id: "a1",
    streaming: false,
    markdown:
      "Pairing works. The spike exchanged the code for a **30 day token** and opened the typed socket.\n\n- Moved `pair()` into `src/connection`\n- Token now lives in `SecretStorage`\n\n```ts\nconst token = await context.secrets.get(\"t3.token\");\nif (!token) return pair(context);\n```\n\n| File | Change |\n| --- | --- |\n| `pair.ts` | new |\n| `session.ts` | edited |",
  },
  { kind: "todo", id: "t1", steps: [
    { id: "s1", text: "Pair as a separate client", state: "done" },
    { id: "s2", text: "Open the typed RPC socket", state: "done" },
    { id: "s3", text: "Draw the Figma file", state: "active" },
    { id: "s4", text: "Build the extension", state: "pending" },
  ] },
  { kind: "command", id: "c1", command: "rg -n wsTicket spike/connect.ts", status: "done", exitCode: 0, durationMs: 3100, output: "12:  const wsTicket = await fetchTicket(token);" },
  { kind: "command", id: "c2", command: "pnpm add effect@4.0.9", status: "failed", exitCode: 1, durationMs: 2200, output: "ERR_PNPM_NO_MATCHING_VERSION  No matching version found for effect@4.0.9" },
  { kind: "files", id: "f1", files: [
    { itemId: "fi1", path: "src/rpc/session.ts", additions: 42, deletions: 8 },
    { itemId: "fi2", path: "src/auth/pair.ts", additions: 14, deletions: 4 },
    { itemId: "fi3", path: "vendor/contracts/VERSION", additions: 2, deletions: 0 },
  ] },
  { kind: "tool", id: "tl1", name: "envpilot  get_variables", status: "done", durationMs: 412 },
  { kind: "search", id: "s1", web: true, query: "vscode webview iframe clipboard", results: 6 },
  { kind: "search", id: "s2", web: false, query: "wsTicket", results: 3 },
  { kind: "approval", id: "ap1", requestId: "req1", title: "Run this command?", detail: "pnpm add effect@4.0.5", status: "approved" },
  { kind: "approval", id: "ap2", requestId: "req2", title: "Run this command?", detail: "rm -rf node_modules", status: "denied" },
  { kind: "subagent", id: "sa1", title: "Explore  find the pairing endpoint", status: "running", childThreadId: "child-1" },
  { kind: "notice", id: "n1", level: "error", text: "Provider disconnected before the turn finished." },
  { kind: "notice", id: "n2", level: "warning", text: "Context is 90% full." },
  { kind: "notice", id: "n3", level: "info", text: "Model switched to Opus 5.5." },
  { kind: "checkpoint", id: "cp1", ordinal: 3, files: 4 },
  { kind: "plan", id: "p1", streaming: false, markdown: "1. Replace the panel and proxy with a native client\n2. Threads in the sidebar, chat beside the editor\n3. Diffs open in the editor's own diff view" },
  { kind: "input", id: "in1", requestId: "req3", status: "pending", questions: [{ id: "q1", prompt: "Which team should own the Figma file?", options: ["Design", "Platform"] }] },
  { kind: "reasoning", id: "r2", text: "", streaming: true, seconds: null },
  { kind: "command", id: "c3", command: "pnpm tsc --noEmit", status: "running", exitCode: null, durationMs: null, output: null },
];

const baseThread: ThreadView = {
  threadId: "thread-1",
  title: "Port pairing flow to the extension",
  project: "t3-dock",
  branch: "feat/native-client",
  state: "running",
  runStartedAt: now - 72_000,
  model: "Opus 5.5",
  runtimeMode: "full-access",
  items: everyKind,
  hasMoreHistory: true,
};

const approvalThread: ThreadView = {
  ...baseThread,
  title: "Install effect and sync contracts",
  state: "needs-input",
  runStartedAt: null,
  hasMoreHistory: false,
  items: [
    { kind: "user", id: "u1", text: "Install effect 4.0.5 and sync the vendored contracts.", files: [] },
    { kind: "assistant", id: "a1", streaming: false, markdown: "I need to add the dependency first." },
    { kind: "approval", id: "ap1", requestId: "req1", title: "Run this command?", detail: "pnpm add effect@4.0.5", status: "pending" },
  ],
};

const idleThread: ThreadView = {
  ...baseThread,
  title: "Show elapsed time in the status bar",
  state: "idle",
  runStartedAt: null,
  hasMoreHistory: false,
  items: [
    { kind: "user", id: "u1", text: "Show elapsed time for the running turn in the status bar. Clicking it should focus that thread.", files: [] },
    ...everyKind.filter((item) => item.kind === "files"),
    { kind: "assistant", id: "a1", streaming: false, markdown: "Done. The status item shows elapsed time while a turn runs and focuses that thread on click." },
    { kind: "checkpoint", id: "cp1", ordinal: 3, files: 4 },
  ],
};

const launchOptions: LaunchOptions = {
  projects: [
    { id: "p1", title: "t3-dock" },
    { id: "p2", title: "wryte.xyz" },
  ],
  defaultProjectId: "p1",
  models: [
    { key: "opus", label: "Opus 5.5" },
    { key: "sonnet", label: "Sonnet 5.5" },
  ],
  defaultModelKey: "opus",
  runtimeModes: ["full-access", "auto", "auto-accept-edits", "approval-required"],
};

const online: HostMessage = { type: "connection", state: { kind: "online" } };

const SCREENS: Record<string, readonly HostMessage[]> = {
  running: [online, { type: "thread", view: baseThread }],
  approval: [online, { type: "thread", view: approvalThread }, { type: "error", message: "Could not open the diff: file was deleted." }],
  offline: [{ type: "connection", state: { kind: "offline", message: "Lost connection to T3.", retryInSec: 8 } }, { type: "thread", view: idleThread }],
  new: [online, { type: "thread", view: null }, { type: "launchOptions", options: launchOptions }],
  loading: [{ type: "connection", state: { kind: "connecting" } }],
  unpaired: [{ type: "connection", state: { kind: "unpaired" } }],
};

const params = new URLSearchParams(location.search);
const screen = params.get("s") ?? "running";
// ?w=320 clamps the panel width; headless Chrome will not size a window below ~500px.
const width = params.get("w");
if (width) document.documentElement.style.width = `${width}px`;

window.addEventListener("t3dock:post", (event) => {
  const message = event instanceof CustomEvent ? event.detail : undefined;
  console.log("webview posted", message);
  if (typeof message === "object" && message !== null && "type" in message && message.type === "ready") {
    for (const hostMessage of SCREENS[screen] ?? []) window.postMessage(hostMessage, "*");
  }
});
