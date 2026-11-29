# T3 Dock

A Cursor-style sidebar for your T3 Code server, in VS Code and Cursor. It shows the threads of the project
you have open, renders each thread cleanly (folded commands, subagent and delegated-thread cards, approvals,
diffs), and lets you write, steer, switch models and run agents without leaving the editor.

> **Not affiliated with T3 Code.** T3 Dock is an independent, unofficial project. It is not made, endorsed or
> supported by T3 Tools Inc. or the [T3 Code](https://github.com/pingdotgg/t3code) team. It is a client: it
> talks to a T3 Code server you already run, over the same API and protocol T3's own apps use, and brings most
> of T3 Code's features into a VS Code or Cursor extension. T3 Code itself is never modified. The small part of
> T3's protocol code that the extension reuses is vendored unchanged under `vendor/t3` with its MIT license.

## Getting started

**You need**

- A running T3 Code server. T3 Dock connects to `http://localhost:3773` by default (change it with the
  `t3Dock.url` setting). Install and start T3 Code first, following
  [its instructions](https://github.com/pingdotgg/t3code).
- VS Code 1.90 or newer, or Cursor.

**Install**

1. Download `t3-dock.vsix` from the latest [release](https://github.com/rafay99-epic/t3-dock/releases).
2. Install it: Command Palette, **Extensions: Install from VSIX...**, pick the file. Or from a terminal:
   `code --install-extension t3-dock.vsix` (use `cursor` for Cursor).
3. Reload the window.

**Connect**

1. In T3 Code, open **Settings**, then **Authorized clients**, then **Create link**.
2. In the editor, run **T3: Connect** and paste the link or code.
3. T3 Dock stores the token (valid 30 days) in the editor's secret storage. You can revoke it in T3 under
   Authorized clients at any time.

**Open it**

- **VS Code:** the T3 panel is in the right sidebar. **Cmd+Alt+L** (Ctrl+Alt+L) shows it.
- **Cursor:** it starts in the activity bar on the left, because Cursor doesn't let extensions place themselves
  next to its agent. Run **T3: Move Panel Next to Cursor's Agent** and pick **New Secondary Side Bar Entry**;
  Cursor remembers the move.
- Open a folder that is a T3 project to see its threads. If it isn't one yet, the panel offers **Add to T3**.

## What it does

- **Threads:** this project's threads with status, unread markers, PR and check state, shelves and search.
- **Transcript:** answers in markdown; each run's work folds into one line ("Ran 4 commands, edited 2 files");
  edits open native diffs; long threads load earlier turns on demand.
- **Composer:** Enter sends (steers while a run is going), Cmd+Enter queues; model picker (switching providers
  hands the context over); permission and plan modes; paste images; `@` a thread, `$` a skill.
- **Agents:** subagent and delegated cards with live progress, council runs, the family view, hand off to
  another model, send to several models, fork, side chat, merge back.
- **Editor:** PR status and check notifications, Keep / Undo on agent edits, Switch Thread (Cmd+Alt+J),
  localhost links in Simple Browser.

Settings: `t3Dock.url`, `t3Dock.logLevel`, `t3Dock.follow`, `t3Dock.inlineReview`, `t3Dock.notifyRunFinished`,
`t3Dock.devtools`.

## When something breaks

**T3: Show Logs** opens the output channel and the log file (JSON lines, rotated, secrets redacted). Set
`t3Dock.logLevel` to `debug` or `trace` for every RPC and stream event. **T3: Copy Diagnostics** copies
versions, connection state and the log path for a bug report.

## Releases and versions

Every merge to `main` is released automatically. The version is the number of commits on `main`: the first
commit is `0.1.0`, the second `0.2.0`, and so on (`scripts/version.mjs`). Pull requests are squash-merged, so
one merged PR is one commit is one release. The release workflow builds the VSIX, tags `v0.N.0` and publishes a
GitHub release with generated notes. Nobody bumps a version by hand.

## Contributing

`main` is protected: changes land only through pull requests, which must pass CI and are squash-merged. Use
conventional commit titles (`feat:`, `fix:`, `chore:`); the PR title becomes the commit and release note.

```sh
pnpm install
pnpm dev                       # watch build; F5 runs the Extension Development Host
pnpm check                     # typecheck (tsgo), lint, tests, React Doctor
pnpm package                   # builds, checks bundle size, writes t3-dock.vsix at the next version
node scripts/sync-t3.mjs v<serverVersion>   # refresh T3's vendored protocol code when the server updates
```

The UI gallery (`node test/gallery/build.mjs`) renders every panel state to PNGs for review.

## House rules

`pnpm lint` and CI enforce these:

- **No comments.** Names and types explain the code (`t3dock/no-comments`, also for CSS). Only lint and type
  directives are allowed.
- **Types:** strict TypeScript, `no-explicit-any` and the `no-unsafe-*` family.
- **Performance:** no array lookups inside loops, no inline handlers passed to memoized components, no full
  transcript posts to the panel, no continuously repainting animations. React Doctor must score 90 or more.
  The bundle has a size budget (`scripts/check-size.mjs`) and the transcript pipeline has a timing budget
  (`test/replay`). CI writes the React Doctor score and bundle sizes to the job summary.
- **Safety:** no `innerHTML`, no secrets in logs, no `console` (use the Effect logger or the panel's log
  message), no floating Effects.
- **Copy:** no em dashes.

## License

[MIT](LICENSE). `vendor/t3` is T3 Code's code under its own [MIT license](vendor/t3/LICENSE).
