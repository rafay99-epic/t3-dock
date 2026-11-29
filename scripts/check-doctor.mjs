// React Doctor gate for `pnpm check`: fails when the panel's health score drops below MIN_SCORE.
// MIN_SCORE was set on 2026-11-29: 91 on the phase 1 panel, 81 mid phase 2-5 (all warnings: a11y and
// complexity, no errors). Raise it as the score improves; never lower it to get a change through.
// React Doctor computes the score through its API, so this needs network. T3DOCK_DOCTOR_MIN overrides.
import { spawnSync } from "node:child_process";
import path from "node:path";

const MIN_SCORE = Number(process.env.T3DOCK_DOCTOR_MIN ?? 80);
const bin = path.join("node_modules", ".bin", "react-doctor");

const run = spawnSync(bin, ["--score", "--yes", "--no-supply-chain"], { encoding: "utf8", timeout: 180_000 });
const score = Number((run.stdout ?? "").trim().split("\n").at(-1));

if (!Number.isFinite(score)) {
  process.stderr.write(`React Doctor gave no score (exit ${run.status ?? "timeout"}).\n${run.stderr ?? ""}\nRun \`npx react-doctor --verbose\` to see why.\n`);
  process.exit(1);
}
if (score < MIN_SCORE) {
  process.stderr.write(`React Doctor score ${score} is below ${MIN_SCORE}. Run \`npx react-doctor --verbose\` for the findings.\n`);
  process.exit(1);
}
process.stdout.write(`React Doctor score ${score} (minimum ${MIN_SCORE})\n`);
