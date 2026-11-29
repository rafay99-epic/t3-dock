import { appendFileSync, statSync } from "node:fs";

const KB = 1024;
const budgets = [
  { file: "out/extension.cjs", budget: 1100 * KB, label: "Extension host bundle" },
  { file: "out/panel.js", budget: 560 * KB, label: "Panel script" },
  { file: "out/panel.css", budget: 72 * KB, label: "Panel styles" },
];

const kb = (bytes) => `${(bytes / KB).toFixed(1)} KB`;
const rows = budgets.map(({ file, budget, label }) => {
  const size = statSync(file).size;
  return { label, file, size, budget, ok: size <= budget };
});

for (const row of rows) {
  process.stdout.write(`${row.ok ? "ok  " : "OVER"} ${row.file} ${kb(row.size)} / ${kb(row.budget)}\n`);
}

const summary = process.env.GITHUB_STEP_SUMMARY;
if (summary) {
  const table = rows.map((r) => `| ${r.label} | \`${r.file}\` | ${kb(r.size)} | ${kb(r.budget)} | ${r.ok ? "ok" : "over budget"} |`);
  appendFileSync(summary, ["### Bundle size", "", "| Bundle | File | Size | Budget | |", "| --- | --- | --- | --- | --- |", ...table, ""].join("\n"));
}

const over = rows.filter((r) => !r.ok);
if (over.length > 0) {
  process.stderr.write(`\n${over.length} bundle${over.length === 1 ? "" : "s"} over budget. Trim the bundle or raise the budget in scripts/check-size.mjs on purpose.\n`);
  process.exit(1);
}
