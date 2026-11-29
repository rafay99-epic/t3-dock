# T3 Dock v1: implementation plan

The approved plan, with flows, mockups and decisions, is `docs/plan.html` (approved 2026-11-29). This file is
the map for building it. T3 is never modified; the extension is one more client of the server.

## Decisions (settled)

- **D1 placement:** sidebar webview view. VS Code: secondary (right) sidebar. Cursor: activity bar (left);
  Cursor reserves the right side for its agent. Draggable to the bottom panel. Coexists with other extensions.
- **D2 protocol:** keep only T3's contracts + thread stream reducer (`scripts/sync-t3.mjs`, `vendor/t3`).
  Everything else is ours. No T3 UI code, no Tailwind, no WebAssembly.
- **D3 look:** native. Colors and fonts from the editor theme (`--vscode-*`), codicons.
- **D4 order:** phases 0-5, all built. Reading (2) then writing (3).
- `delegated_task.request` is accepted from a client (confirmed by the user): "hand this to another model".

## Layout

```
src/                          extension host (Node). Effect services wired in runtime.ts
  extension.ts                activate: runtime, views, commands
  runtime.ts                  ManagedRuntime from the service layers
  errors.ts                   Data.TaggedError types (AuthRejected, ServerUnreachable, CommandRejected, ...)
  config.ts                   settings: url, logLevel, follow, devtools
  log/                        Effect Logger -> LogOutputChannel + rotating JSONL file, token redaction
  t3/                         talking to T3
    connection.ts             token -> ticket -> socket -> typed RPC; ConnectionState; reconnect Schedule
    shell.ts                  projects + thread shells (subscribeShell)
    threads.ts                ref-counted thread streams (T3 reducer), history paging
    commands.ts               every dispatch: send/steer/queue/stop/approve/answer/secrets/launch/fork/switch/delegate/PR
    attachments.ts            image uploads (attachments.createUploadUrl)
  model/                      pure functions, unit tested
    projects.ts               open folders -> T3 projects
    threadList.ts             shell -> this project's rows + status
    transcript.ts             projection -> TranscriptRow[] (our own view model)
    patch.ts                  row lists -> minimal patches for the panel
  panel/
    protocol.ts               Effect Schemas for host <-> panel messages (shared with webview/)
    provider.ts               WebviewViewProvider: html/CSP, decode intents, push patches
  editor/                     diff, follow mode, Keep/Undo review, status bar, notifications, terminal, PR
webview/                      the panel (React, plain). Renders patches, sends intents
  main.tsx, App.tsx, store.ts, bridge.ts
  components/                 ThreadList, Transcript + rows, Composer, AgentCard, ...
  panel.css                   theme variables + codicons
eslint/                       our custom lint rules (performance and safety)
test/                         node --test over pure model code + replayed thread snapshots
```

## Parallel work: file ownership

Shared files are edited with small, anchored additions only (never rewritten): `src/panel/protocol.ts`
(add your view types and intents), `docs/plan.md` (tick your phase). Each feature owns:

| Feature | Owns |
|---|---|
| Reading (phase 2) | `src/model/transcript*.ts`, `src/panel/handlers/reading.ts`, `webview/components/transcript/**`, `webview/components/markdown/**`, `test/transcript*.test.ts`, `test/fixtures/**` |
| Writing (phase 3) | `src/t3/commands.ts`, `src/t3/attachments.ts`, `src/model/models.ts`, `src/panel/handlers/writing.ts`, `webview/components/composer/**`, `webview/components/header/ModelChip.tsx` |
| Agents (phase 4) | `src/model/agents.ts`, `src/panel/handlers/agents.ts`, `webview/components/agents/**`, `webview/components/header/AgentsButton.tsx` |
| Editor (phase 5) | `src/editor/**`, `src/views/**`, `src/follow.ts`, `src/model/threadList.ts`, `src/panel/handlers/editor.ts`, `webview/components/header/PullRequestChip.tsx`, `webview/components/editor/**` |
| Tooling | `eslint/**`, `eslint.config.mjs`, `.vscode/**`, `package.json` scripts, `test/replay/**` |

Core (me): `src/t3/{connection,shell,threads,http,tokens}.ts`, `src/runtime.ts`, `src/extension.ts`,
`src/panel/{provider,intents}.ts`, `src/model/{projects,patch,header}.ts`, `webview/{App,main,store,bridge}.tsx?`,
`webview/components/{ThreadView,threads/ThreadList}.tsx`, `webview/panel.css`. Feature CSS goes in
`webview/components/<feature>/<feature>.css` (merged at build).

Checks: `node scripts/build.mjs --dev --out=/tmp/<you>`, then
`T3DOCK_OUT=/tmp/<you> T3DOCK_FOLDER=<folder> [T3DOCK_THREAD=<id>] node test/live/panel.cjs`,
`T3DOCK_OUT=/tmp/<you> node test/live/preview.mjs /tmp/<you>/p.html`,
`node test/live/screenshot.mjs /tmp/<you>/p.html /tmp/<you>/shot.png 3000 420 900`.

## Phases (status)

- [x] 0 Reset and foundations: drop T3 web port, Effect services, logger, errors, tsgo projects. (ESLint + custom rules, `pnpm check`, F5 config: Tooling.)
- [x] 1 Panel and threads: project match, thread list, open thread, streaming markdown, Load earlier turns. (Add project dispatch: Agents.)
- [ ] 2 Transcript: work groups (auto-collapse), commands + output, edits -> native diff, reasoning, approvals, questions, plans, dividers, turn summary.
- [ ] 3 Composer: send/steer/queue/stop, model + effort (switch across providers via provider.switch), modes, images, context chips, @thread, $skills, secret requests.
- [ ] 4 Agents: cards + groups, drill-down, family tree, council, several-models send, delegate (delegated_task.request), fork, side chat, merge back.
- [ ] 5 Editor glue: PR chips + watching, inline Keep/Undo, follow mode, run in terminal, Simple Browser, keybindings, palette.

## Protocol facts (T3 0.1.12-nightly.20261122.5085)

- Pair: POST /oauth/token (token-exchange grant, environment-bootstrap subject) -> 30 day bearer.
- Socket: POST /api/auth/websocket-ticket/rpc, then /ws?wsTicket=..&orchestrationProtocol=2. Effect RPC, JSON.
- HTTP JSON must be decoded with `Schema.toCodecJson(schema)`.
- Shell: orchestration.subscribeShell -> snapshot | project.updated/removed | thread.updated/removed | snapshot-required.
- Thread: orchestration.subscribeThread {acceptBoundedSnapshot} -> snapshot | event; history via
  GET /api/orchestration/threads/:id/history?cursor (applyThreadHistoryPage).
- Send: message.dispatch (deliveryIntent auto|steer|restart; dispatchMode queue_after_active to queue), context.records
  (thread / skill / file records), attachments, modelSelection. Stop: thread.stop. Approve: runtime-request.respond.
- Model: thread.model-selection.set (same provider), provider.switch (cross provider, context handoff).
- Modes: thread.runtime-mode.set, thread.interaction-mode.set (plan).
- Launch: orchestration.launchThread. Fork/side chat: thread.fork {sideChat}; merge: thread.merge_back.
- Agents: subagent turn items + projection.subagents; orchestration.getThreadFamily; delegated_task.request;
  subagent.stop. Child threads: lineage.relationshipToParent, delegatedFrom.
- Secrets: secrets.answerRequest. Images: attachments.createUploadUrl -> POST bytes; assets.createUrl to display.
- PRs: thread.pull-request.link / .watch / .sync / .unlink.
- Projects: projects.mutate {project.create}.
