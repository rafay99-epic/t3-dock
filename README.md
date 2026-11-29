# T3 Dock

T3 Code docked inside VS Code or Cursor, with the editor following the agent's edits.

- **T3: Open** (`ctrl+alt+cmd+t`) opens the T3 web UI in a panel beside your code.
- **Follow mode** (status bar `T3 follow`): when a file changes on disk, it opens without stealing focus, scrolls to the changed lines and flashes them. Pauses for 4s after you type or click in an editor.

T3 refuses to be framed (`X-Frame-Options: DENY`), so the panel loads it through a loopback proxy on a random port that strips the framing headers and makes the session cookie usable inside the iframe.

## Settings

- `t3Dock.url`: T3 server URL (default `http://localhost:3773`)
- `t3Dock.follow`: follow mode on/off

## Build

```sh
pnpm install
pnpm package   # builds t3-dock.vsix
code --install-extension t3-dock.vsix --force
cursor --install-extension t3-dock.vsix --force
```
