# T3 Dock build plan

T3 is never modified. The extension is one more client of the server.

## v0.3: T3's own UI in one editor tab (current)

Direction (2026-11-29, revised): a native-feeling editor extension, like the Claude Code extension,
with T3's look and behavior. The tab is scoped to the project open in the editor: its threads (home),
then a thread rendered the T3 way (auto-collapsed commands and subagents, delegation, handoffs, model
and provider icons), and a side pane where a child thread opens. No all-projects sidebar, no
WebAssembly. T3's layout and accents on the editor's background and fonts; light or dark follows the
editor theme. Same in VS Code and Cursor (editor tab).

How:

- **Vendor T3's client code at the server tag** (`scripts/sync-t3.mjs <tag>`), the same idea as contracts.
  The script copies the import closure of a short entry list (session-logic, MessagesTimeline.logic,
  the thread stream reducer) from `apps/web/src` and `packages/*` into `vendor/t3/`, keeping T3's paths.
  `vendor/t3/packages/*` are linked as `@t3tools/*` packages, so imports resolve unchanged; `~/` maps to
  `vendor/t3/apps/web/src`. Never hand-edit `vendor/t3`; fix things in shims or in our code.
- **The webview is a T3 client.** T3 answers CORS with `*`, so the webview opens its own socket and HTTP
  calls with the token the host hands it. It runs the same pipeline as T3 web:
  thread stream -> `applyThreadStreamItem` -> `deriveTimelineEntriesFromVisibleTurnItems` ->
  `deriveMessagesTimelineRows` -> rows.
- **Row components are ported by hand** from T3 web (TimelineUserMessageRow, TimelineAssistantRows,
  TimelineWorkGroupRows, TimelineWorkEntryRow, V2LifecycleRow/TimelineV2EventRow, approvals, composer)
  keeping T3's markup and Tailwind classes. T3's `index.css` tokens are vendored; Tailwind v4 builds the
  webview CSS. Icons are lucide-react, like T3.
- **The host keeps the editor side:** pairing and the token (SecretStorage), status bar, approval
  notifications, follow mode, opening files and native diffs, and the command that opens the T3 tab.

Phases (commit each):

1. Vendoring (sync-t3.mjs, linked packages, shims) and the browser T3 client in the webview.
2. Sidebar by project (folders, status icons, add project, new thread) and the thread timeline rows.
3. Composer: send, steer, queue, stop, model and mode, image upload (`attachments.createUploadUrl`)
   and image display (`assets.createUrl`).
4. Side pane for child threads, background work (`pendingBackgroundTasks`), live command output
   (`subscribeCommandOutput`), history paging and virtualized rows, draft screen for new threads.
5. Editor glue: file links open in the editor, diffs open natively, follow mode.

## Protocol facts (T3 0.1.12-nightly.20261122.5085)

- Pair: POST /oauth/token (token-exchange grant, environment-bootstrap subject) -> 30 day bearer.
- Socket: POST /api/auth/websocket-ticket/rpc, then /ws?wsTicket=..&orchestrationProtocol=2. Effect RPC, JSON.
- CORS: `access-control-allow-origin: *` on HTTP routes, so a webview can call T3 directly.
- Shell: orchestration.subscribeShell -> snapshot | project.updated/removed | thread.updated/removed | snapshot-required.
- Thread: orchestration.subscribeThread -> snapshot | event (applyThreadStreamItem); render projection.visibleTurnItems.
- Send: dispatchCommand message.dispatch, dispatchMode start_immediately | queue_after_active | steer_active{targetRunId} | restart_active{targetRunId}.
- Stop: run.interrupt. Approve: runtime-request.respond (accept | acceptForSession | acceptAlways | decline | cancel).
- Restore: checkpoint.rollback. New thread: orchestration.launchThread.
- Diff: getTurnDiff / getFullThreadDiff return unified git patches.
- Images: attachments.createUploadUrl -> POST bytes to the relative URL -> message.dispatch attachments[{type,id,name,mimeType,sizeBytes}].
  Display: assets.createUrl({resource:{_tag:"attachment",attachmentId}}) -> signed relative URL.
- Agents: subagent turn items + projection.subagents; orchestration.getThreadFamily for the whole tree;
  thread.lineage.relationshipToParent and thread.delegatedFrom mark child threads (T3 lists them only under the parent).
- Background: thread.pendingBackgroundTasks (subagent | command | monitor | background_task).
- Commands: orchestration.getTurnItem for withheld output, orchestration.subscribeCommandOutput for live output.

## Editors

VS Code supports `viewsContainers.secondarySidebar`. Cursor reserves it for its own agent, so the T3 tab
lives in the editor area in both editors.
