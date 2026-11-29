import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import path from "node:path";

const MIN_SCORE = Number(process.env.T3DOCK_DOCTOR_MIN ?? 90);
const bin = path.join("node_modules", ".bin", "react-doctor");

const run = spawnSync(bin, ["--score", "--yes", "--no-supply-chain"], { encoding: "utf8", timeout: 180_000 });
const score = Number((run.stdout ?? "").trim().split("\n").at(-1));

if (!Number.isFinite(score)) {
  process.stderr.write(`React Doctor gave no score (exit ${run.status ?? "timeout"}).\n${run.stderr ?? ""}\nRun \`npx react-doctor --verbose\` to see why.\n`);
  process.exit(1);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### React Doctor\n\nScore **${score}** / 100 (gate ${MIN_SCORE}). Run \`pnpm exec react-doctor --verbose\` locally for findings.\n\n`);
}
if (score < MIN_SCORE) {
  process.stderr.write(`React Doctor score ${score} is below ${MIN_SCORE}. Run \`npx react-doctor --verbose\` for the findings.\n`);
  process.exit(1);
}
process.stdout.write(`React Doctor score ${score} (minimum ${MIN_SCORE})\n`);
