// Live check against a running T3 server, outside VS Code. Not part of `pnpm test`.
//   node test/live/smoke.ts            (uses ~/.t3-dock-spike-token, T3_URL or localhost:3773)
// Exercises the real modules: T3Connection, the shell reducer, T3's vendored thread reducer and
// the chat view model, then prints what the extension would render.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { T3Connection, fetchServerVersion } from "../../src/connection/client.ts";
import { applyShellItem, emptyShell, groupForTree, runStateOf, type ShellState } from "../../src/state/shell.ts";
import { ThreadState } from "../../src/state/thread.ts";

const baseUrl = process.env.T3_URL ?? "http://localhost:3773";
const token = readFileSync(join(homedir(), ".t3-dock-spike-token"), "utf8").trim();
console.log("server", await fetchServerVersion(baseUrl));

let shell: ShellState = emptyShell;
const done = new Promise<void>((resolve, reject) => {
  const conn = new T3Connection(
    { baseUrl: () => baseUrl, token: async () => token },
    {
      onState: (s) => console.log("state", JSON.stringify(s)),
      onAuthRejected: () => reject(new Error("auth rejected")),
      onConnected: (rpc) => {
        conn.subscribe(
          (r) => r["orchestration.subscribeShell"]({}),
          (item) => {
            shell = applyShellItem(shell, item);
            if (item.kind !== "snapshot") return;
            const groups = groupForTree(shell, [process.cwd()]);
            console.log(`shell: ${shell.projects.size} projects, ${shell.threads.size} threads, ${groups.length} tree groups`);
            for (const g of groups.slice(0, 3)) console.log(`  ${g.project.title} (${g.threads.length})`, g.threads.slice(0, 2).map((t) => `${runStateOf(t)}: ${t.title}`).join(" | "));
            const target = [...shell.threads.values()].find((t) => t.activeRunId) ?? groups[0]?.threads[0];
            if (!target) return resolve();
            const thread = new ThreadState(target.id);
            let events = 0;
            conn.subscribe(
              (r) => r["orchestration.subscribeThread"]({ threadId: target.id, acceptBoundedSnapshot: true }),
              (ti) => {
                thread.apply(ti);
                if (ti.kind === "event") events++;
                if (ti.kind !== "snapshot") return;
                const view = thread.view(target, shell.projects.get(target.projectId));
                const kinds = view.items.reduce<Record<string, number>>((m, i) => ({ ...m, [i.kind]: (m[i.kind] ?? 0) + 1 }), {});
                console.log(`thread "${view.title}" [${view.state}] model=${view.model} mode=${view.runtimeMode} items=${view.items.length} more=${view.hasMoreHistory}`);
                console.log("  kinds", JSON.stringify(kinds));
                console.log("  last", JSON.stringify(view.items.at(-1)).slice(0, 200));
              },
              (err) => reject(new Error(err)),
            );
            setTimeout(() => {
              console.log(`events applied in 6s: ${events}`);
              conn.dispose();
              resolve();
            }, 6000);
          },
          (err) => reject(new Error(err)),
        );
        void rpc;
      },
    },
  );
  conn.start();
});
await done;
process.exit(0);
