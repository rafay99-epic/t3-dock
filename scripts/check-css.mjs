// The CSS half of t3dock/no-repainting-animation: ESLint doesn't parse .css, so this scans the panel's
// stylesheets with the same detector (eslint/css.ts). Exits 1 with file:line messages on problems.
// Usage: node scripts/check-css.mjs [files...]   (default: webview/**/*.css)
import { globSync, readFileSync } from "node:fs";
import { animationProblems } from "../eslint/css.ts";

const files = process.argv.length > 2 ? process.argv.slice(2) : globSync("webview/**/*.css");
let count = 0;
for (const file of files) {
  const css = readFileSync(file, "utf8");
  for (const { index, message } of animationProblems(css)) {
    const line = css.slice(0, index).split("\n").length;
    process.stderr.write(`${file}:${line}  ${message}  t3dock/no-repainting-animation\n`);
    count++;
  }
}
if (count > 0) {
  process.stderr.write(`\n${count} repainting animation problem${count === 1 ? "" : "s"} in CSS\n`);
  process.exit(1);
}
