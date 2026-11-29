import { execFileSync } from "node:child_process";

const commits = Number(execFileSync("git", ["rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim());
if (!Number.isInteger(commits) || commits < 1) {
  process.stderr.write("Could not count commits. In CI, check out with fetch-depth: 0.\n");
  process.exit(1);
}
process.stdout.write(`0.${commits}.0\n`);
