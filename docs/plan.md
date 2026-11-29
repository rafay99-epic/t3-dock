# T3 Dock v1 build plan

Design: https://www.figma.com/design/Eoeu7255swHbMEW3xGEePl (approved 2026-11-29).
T3 is never modified. The extension is one more client of the server.

## Layout

```
src/                      extension host (Node, bundled to out/extension.js)
  extension.ts            activate: wires everything
  protocol.ts             host <-> webview message types (shared with webview/)
  connection/
    pairing.ts            parse pairing input, token exchange, SecretStorage
    backoff.ts            reconnect schedule
    client.ts             socket lifecycle + typed RPC (Effect RPC over vendored contracts)
  state/
    shell.ts              projects + threads from orchestration.subscribeShell
    thread.ts             one thread via vendored applyThreadStreamItem
    chatModel.ts          projection -> ChatItem[] for the webview
  views/
    threadsTree.ts        TreeView (activity bar)
    chatView.ts           WebviewView (secondary sidebar) + editor tab fallback
    statusBar.ts
    approvals.ts          notifications when chat is hidden
    diff.ts               unified patch -> native vscode.diff
  follow.ts               follow agent edits (kept from the first version)
webview/                  chat UI (React, bundled to out/webview.js)
vendor/contracts          @t3tools/contracts at the server tag (scripts/sync-contracts.sh)
vendor/client             official thread reducer chain at the same tag, plus threadPullRequests shim
test/                     node --test, pure seams only
```

## Protocol facts (T3 0.1.12-nightly.20261122.5085)

- Pair: POST /oauth/token (token-exchange grant, environment-bootstrap subject) -> 30 day bearer.
- Socket: POST /api/auth/websocket-ticket/rpc, then /ws?wsTicket=..&orchestrationProtocol=2. Effect RPC, JSON.
- Shell: orchestration.subscribeShell -> snapshot | project.updated/removed | thread.updated/removed | snapshot-required.
- Thread: orchestration.subscribeThread -> snapshot | event (applyThreadStreamItem) ; render projection.visibleTurnItems.
- Send: dispatchCommand message.dispatch, dispatchMode start_immediately | queue_after_active | steer_active{targetRunId} | restart_active{targetRunId}.
- Stop: run.interrupt. Approve: runtime-request.respond (accept | acceptForSession | acceptAlways | decline | cancel).
- Restore: checkpoint.rollback. New thread: orchestration.launchThread.
- Diff: getTurnDiff / getFullThreadDiff return unified git patches.

## Editors

VS Code supports `viewsContainers.secondarySidebar`. Cursor (VS Code 1.128 base) does not; the chat view then
falls back to Explorer, and `T3: Open Chat in Editor` is the second fallback.
