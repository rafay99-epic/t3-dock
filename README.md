# T3 Dock

A native VS Code and Cursor client for your T3 Code server. Threads, chat, approvals and diffs live in
the editor. T3 itself is never modified: T3 Dock is one more client next to the web, desktop and mobile apps,
using the same pairing and the same typed RPC.

- **The T3 tab** (**T3: Open T3**, or click any thread): T3's own interface in one editor tab, the same in
  VS Code and Cursor. Threads grouped by project, the thread with every command, subagent and delegated
  thread as T3 shows them, and the side pane where a child thread opens next to its parent. The composer
  sends, steers, queues and stops the way T3 does, with image uploads.
- **Threads view** (activity bar): a light native list of the same threads; clicking one opens the tab.
- **Diffs** open in the editor's own diff views, with your real file on the right when the patch still applies.
- **Approvals** show as notifications when the tab isn't showing that thread.
- **Status bar**: idle, running with elapsed time, approval needed, offline.
- **Follow mode** (eye toggle): while a T3 turn runs, files the agent writes open in a preview tab with the changed lines marked. It waits while you type.

How the tab works: it runs T3 web's own timeline code, vendored at your server's version, with T3's row
components ported on top. See `docs/plan.md`.

Design: [Figma](https://www.figma.com/design/Eoeu7255swHbMEW3xGEePl). Plan and protocol notes: `docs/plan.md` in the repo.

## Connect

Run **T3: Connect**, then paste a pairing link or code from T3 (Settings, Authorized clients, Create link).
The token (30 days) is kept in the editor's secret storage. Revoke it in T3 at any time.

Settings: `t3Dock.url` (default `http://localhost:3773`), `t3Dock.follow`.

## When T3 updates

```sh
curl -s localhost:3773/.well-known/t3/environment   # note serverVersion
node scripts/sync-t3.mjs v<serverVersion>           # copies T3's client code at that tag into vendor/t3
pnpm typecheck                                     # protocol changes show up here
```

The sync lists the npm packages the copied code needs (with T3's pinned versions) and warns if the
server's `effect` version differs from ours. A version notice also appears in the
Threads view when the server and the synced contracts differ.

## Develop

```sh
pnpm install
pnpm test                      # unit tests (pure seams)
pnpm typecheck
pnpm build                     # out/extension.cjs + out/webview.js/css
node test/live/activate.cjs    # activates the built bundle with a fake vscode, against the server
node test/live/preview.mjs <threadId> && node test/live/screenshot.mjs <page> shot.png   # the real tab, live
pnpm package                   # t3-dock.vsix
code --install-extension t3-dock.vsix --force
cursor --install-extension t3-dock.vsix --force
```

`node scripts/build.mjs --tab-only --out=<dir>` builds just the tab, for parallel work.
