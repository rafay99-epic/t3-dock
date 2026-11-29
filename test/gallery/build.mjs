// Builds the UI state gallery: bundles the panel, renders every scenario in test/gallery/scenarios.ts
// to its own page, screenshots each with test/live/screenshot.mjs, and writes an index for reviewers.
//   node test/gallery/build.mjs            all scenarios
//   node test/gallery/build.mjs cards      only scenarios whose name contains "cards" (numbers unchanged)
// Output: /tmp/t3dock-gallery/shots/<NN>-<name>.png and /tmp/t3dock-gallery/index.md.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { scenarios } from "./scenarios.ts";
import { THEMES } from "./themes.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const OUT = "/tmp/t3dock-gallery";
const filter = process.argv[2];
const CONCURRENCY = 4;

const numbered = scenarios.map((s, i) => ({ ...s, file: `${String(i + 1).padStart(2, "0")}-${s.name}` }));
const names = new Set();
for (const s of numbered) {
  if (names.has(s.name)) throw new Error(`duplicate scenario name ${s.name}`);
  names.add(s.name);
}
const selected = filter ? numbered.filter((s) => s.name.includes(filter)) : numbered;

execFileSync(process.execPath, ["scripts/build.mjs", "--dev", `--out=${OUT}/out`], { cwd: root, stdio: "inherit" });
for (const dir of ["html", "shots"]) {
  if (!filter) rmSync(path.join(OUT, dir), { recursive: true, force: true });
  mkdirSync(path.join(OUT, dir), { recursive: true });
}

const runner = readFileSync(path.join(import.meta.dirname, "runner.js"), "utf8");
const asset = (name) => `file://${OUT}/out/${name}`;
const json = (value) => JSON.stringify(value).replace(/<\/script/gi, "<\\/script");

function page(s) {
  const theme = THEMES[s.theme ?? "dark"];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${s.file}</title>
<link rel="stylesheet" href="${asset("codicon.css")}"><link rel="stylesheet" href="${asset("panel.css")}">
<style>html{${theme.css}}</style></head>
<body class="${theme.bodyClass}" data-vscode-theme-kind="${theme.kind}"><div id="root"></div>
<script>window.SCENARIO = ${json({ messages: s.messages, replies: s.replies ?? [], actions: s.actions ?? [] })};</script>
<script>${runner}</script>
<script src="${asset("panel.js")}"></script></body></html>`;
}

/** Real time the page needs: load, replay, then each action plus its settle delay. */
const waitFor = (s) => 1600 + (s.actions ?? []).reduce((ms, a) => ms + 300 + ("wait" in a ? a.wait : 0) + ("images" in a ? 600 : 0), 0);

/** Screenshots one scenario; resolves with the console problems it printed. */
function shoot(s) {
  const html = path.join(OUT, "html", `${s.file}.html`);
  writeFileSync(html, page(s));
  const png = path.join(OUT, "shots", `${s.file}.png`);
  const args = [path.join(root, "test/live/screenshot.mjs"), html, png, String(waitFor(s)), String(s.width ?? 420), String(s.height ?? 900)];
  const attempt = () =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, args, { stdio: ["ignore", "pipe", "pipe"] });
      // Headless Chrome occasionally hangs; kill it so one shot can't stall the run (the retry gets a fresh one).
      const killer = setTimeout(() => child.kill("SIGKILL"), waitFor(s) + 30_000);
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (code) => {
        clearTimeout(killer);
        resolve({ code, out });
      });
    });
  return attempt()
    .then((r) => (r.code === 0 ? r : attempt()))
    .then(({ code, out }) => {
      const problems = out
        .split("\n")
        .filter((line) => /^\[(exception|console\.error|console\.warn|log\.error)\]/.test(line) || (code !== 0 && line.trim()))
        .map((line) => line.trim());
      if (code !== 0) problems.unshift(`screenshot.mjs exited with ${code}`);
      return { ...s, png, problems };
    });
}

const results = [];
const queue = [...selected];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      const result = await shoot(s);
      results.push(result);
      console.log(`${result.problems.length ? "!" : " "} ${result.file}${result.problems.length ? `  (${result.problems.length} console problems)` : ""}`);
    }
  }),
);
results.sort((a, b) => a.file.localeCompare(b.file));

// The index covers every scenario; a filtered run only refreshes its own shots.
const problemsByFile = new Map(results.map((r) => [r.file, r.problems]));
const lines = [
  "# T3 Dock panel: UI state gallery",
  "",
  `Rebuild: \`node test/gallery/build.mjs\` in the t3-dock repo (one scenario or group: \`node test/gallery/build.mjs <name-part>\`).`,
  `Screenshots: \`${OUT}/shots/<NN>-<name>.png\`. Pages: \`${OUT}/html/\`. Built from the panel bundle in \`${OUT}/out\`.`,
  `Default size 420x900 (a typical sidebar), 1x scale, VS Code Dark Modern unless noted. Content is staged from test/gallery/scenarios.ts; \`${numbered.find((s) => s.name === "thread-recorded")?.file}\` replays a real thread recorded from the live server.`,
  "",
  "| Shot | Size / theme | State | Look for |",
  "| --- | --- | --- | --- |",
  ...numbered.map((s) => `| \`${s.file}\` | ${s.width ?? 420}x${s.height ?? 900} ${THEMES[s.theme ?? "dark"].label} | ${s.shows} | ${s.look} |`),
];
const withProblems = results.filter((r) => r.problems.length > 0);
lines.push("", "## Console problems during capture", "");
if (withProblems.length === 0) lines.push(filter ? `None in this run (filter: ${filter}).` : "None.");
for (const r of withProblems) lines.push(`- \`${r.file}\``, ...r.problems.slice(0, 8).map((p) => `  - ${p.replace(/\|/g, "\\|").slice(0, 400)}`));
writeFileSync(path.join(OUT, "index.md"), `${lines.join("\n")}\n`);

console.log(`\n${results.length} shots in ${OUT}/shots, ${withProblems.length} with console problems. Index: ${OUT}/index.md`);
if (problemsByFile.size !== selected.length) process.exitCode = 1;
