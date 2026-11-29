# T3 Dock

A native VS Code and Cursor client for your T3 Code server. Threads, chat, approvals and diffs live in
the editor. T3 itself is never modified: T3 Dock is one more client next to the web, desktop and mobile apps,
using the same pairing and the same typed RPC.

- **Threads view** (activity bar): projects, then threads with a state icon and word (running, approval, failed, age). Badge counts threads waiting on you.
- **Chat** (secondary sidebar in VS Code; Explorer or **T3: Open Chat in Editor** in Cursor): the transcript, approvals, questions, checkpoints and the composer. While a turn runs you can Steer, Queue, Start now or Restart, or Stop it.
- **Diffs** open in the editor's own diff views, with your real file on the right when the patch still applies.
- **Approvals** show as notifications when the chat isn't showing that thread.
- **Status bar**: idle, running with elapsed time, approval needed, offline.
- **Follow mode** (eye toggle): while a T3 turn runs, files the agent writes open in a preview tab with the changed lines marked. It waits while you type.

Design: [Figma](https://www.figma.com/design/Eoeu7255swHbMEW3xGEePl). Plan and protocol notes: [docs/plan.md](docs/plan.md).

## Connect

Run **T3: Connect**, then paste a pairing link or code from T3 (Settings, Authorized clients, Create link).
The token (30 days) is kept in the editor's secret storage. Revoke it in T3 at any time.

Settings: `t3Dock.url` (default `http://localhost:3773`), `t3Dock.follow`.

## When T3 updates

```sh
curl -s localhost:3773/.well-known/t3/environment   # note serverVersion
scripts/sync-contracts.sh v<serverVersion>          # copies contracts + reducer at that tag
pnpm typecheck                                     # protocol changes show up here
```

The sync warns if the server's `effect` version differs from ours. A version notice also appears in the
Threads view when the server and the synced contracts differ.

## Develop

```sh
pnpm install
pnpm test                      # unit tests (pure seams)
pnpm typecheck
pnpm build                     # out/extension.cjs + out/webview.js/css
node test/live/smoke.ts        # live check of the data path against a running server
node test/live/activate.cjs    # activates the built bundle with a fake vscode, against the server
pnpm package                   # t3-dock.vsix
code --install-extension t3-dock.vsix --force
cursor --install-extension t3-dock.vsix --force
```

The chat UI has a browser preview: see the comment at the top of `webview/preview.html`.
