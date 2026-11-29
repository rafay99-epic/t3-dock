# T3 Dock

A Cursor-style sidebar for your T3 Code server, in VS Code and Cursor. It shows the threads of the project
you have open, renders each thread cleanly (folded commands, subagent and delegated-thread cards, approvals,
diffs), and lets you write, steer, switch models and run agents without leaving the editor. T3 is never
modified: the extension is one more client of your server.

- **Panel:** right sidebar in VS Code. In Cursor it starts in the activity bar (Cursor won't let extensions
  place themselves on the agent side); run **T3: Move Panel Next to Cursor's Agent** and pick "New Secondary
  Side Bar Entry" to put it there, and Cursor remembers it. Follows your editor theme.
- **Threads:** this project's threads with status; Add to T3 when the folder isn't a project yet.
- **Transcript:** answers in markdown; each run's work folds into one line ("Ran 4 commands, edited 2 files");
  edits open native diffs; long threads load earlier turns on demand.
- **Composer:** Enter sends (steers while a run is going), Cmd+Enter queues; model picker (switching
  providers hands the context over); permission and plan modes; paste images; `@` a thread, `$` a skill.
- **Agents:** subagent and delegated cards with live progress, council runs, the family view, hand off to
  another model, send to several models, fork, side chat, merge back.
- **Editor:** PR status and check notifications, Keep / Undo on agent edits, Switch Thread
  (Cmd+Alt+J), Show Panel (Cmd+Alt+L), localhost links in Simple Browser.

Plan and architecture: `docs/plan.html` (approved plan), `docs/plan.md` (implementation map).

## Connect

Run **T3: Connect** and paste a pairing link or code from T3 (Settings, Authorized clients, Create link). The
token (30 days) lives in the editor's secret storage.

Settings: `t3Dock.url`, `t3Dock.logLevel`, `t3Dock.follow`, `t3Dock.inlineReview`, `t3Dock.notifyRunFinished`,
`t3Dock.devtools`.

## When something breaks

**T3: Show Logs** opens the output channel and the log file (JSON lines, rotated, secrets redacted). Set
`t3Dock.logLevel` to `debug` or `trace` for every RPC and stream event. **T3: Copy Diagnostics** copies
versions, connection state and the log path.

## When T3 updates

```sh
node scripts/sync-t3.mjs v<serverVersion>   # T3's contracts + thread reducer at that tag
pnpm check                                  # types, lint, tests, React Doctor
```

## Develop

```sh
pnpm install
pnpm dev                       # watch build; F5 runs the Extension Development Host
pnpm check                     # typecheck (tsgo) + lint (our custom rules) + tests + React Doctor
node scripts/build.mjs --dev --out=/tmp/x
T3DOCK_OUT=/tmp/x T3DOCK_FOLDER=~/code/some-project node test/live/panel.cjs   # live, read-only
T3DOCK_OUT=/tmp/x node test/live/preview.mjs && node test/live/screenshot.mjs /tmp/t3dock-preview.html shot.png 3000 420 900
node test/replay/record.ts <threadId> <name>   # record a scrubbed fixture for the replay perf test
pnpm package                   # t3-dock.vsix
```

## House rules (enforced by `pnpm lint`)

No comments anywhere: names and types explain the code (`t3dock/no-comments`, also for CSS). Only lint and type
directives are allowed. The other `t3dock/*` rules: no em dashes, no `innerHTML`, no array lookups inside loops,
no `console` (use the Effect logger or the panel's log message), no secrets in logs, no floating Effects, no full
transcript posts to the panel, no inline handlers passed to memoized components, no continuously repainting
animations. TypeScript runs strict with `no-explicit-any` and the `no-unsafe-*` family. CI (`.github/workflows`)
runs typecheck, lint, tests and React Doctor on every push and pull request, packages the VSIX, and attaches it
to a GitHub release for `v*` tags.
