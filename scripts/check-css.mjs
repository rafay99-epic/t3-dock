import { globSync, readFileSync } from "node:fs";
import { animationProblems, commentProblems } from "../eslint/css.ts";

const checks = [
  ["t3dock/no-repainting-animation", animationProblems],
  ["t3dock/no-comments", commentProblems],
];

const files = process.argv.length > 2 ? process.argv.slice(2) : globSync("webview/**/*.css");
let count = 0;
for (const file of files) {
  const css = readFileSync(file, "utf8");
  for (const [rule, check] of checks) {
    for (const { index, message } of check(css)) {
      const line = css.slice(0, index).split("\n").length;
      process.stderr.write(`${file}:${line}  ${message}  ${rule}\n`);
      count++;
    }
  }
}
if (count > 0) {
  process.stderr.write(`\n${count} CSS problem${count === 1 ? "" : "s"}\n`);
  process.exit(1);
}
