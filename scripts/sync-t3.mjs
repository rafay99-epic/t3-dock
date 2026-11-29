#!/usr/bin/env node
// Copies T3's client code from a local t3code checkout at a tag into vendor/t3, unchanged.
//   node scripts/sync-t3.mjs v0.1.12-nightly.20261122.5085 [path-to-t3code]
// Match the tag to the server (GET /.well-known/t3/environment -> serverVersion).
//
// What gets copied: all of packages/contracts/src, plus the import closure of ENTRIES across
// apps/web/src and packages/*. Paths stay as in T3, so imports resolve without rewriting:
// vendor/t3/packages/<pkg> are linked as @t3tools/<pkg> (package.json "link:" deps) and `~/`
// maps to vendor/t3/apps/web/src. Never hand-edit vendor/t3; it is replaced on every sync.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const ENTRIES = [
  "packages/client-runtime/src/state/threadStream.ts",
  "packages/client-runtime/src/state/threadExecution.ts",
  "packages/client-runtime/src/state/threadCheckpoints.ts",
  "packages/client-runtime/src/state/threadRequests.ts",
  "packages/shared/src/orchestrationV2ThreadError.ts",
  "packages/shared/src/orchestrationV2PendingBackgroundWork.ts",
  "apps/web/src/session-logic.ts",
  "apps/web/src/components/chat/MessagesTimeline.logic.ts",
];
/** Workspace packages whose whole src is copied (the host and webview import widely from them). */
const WHOLE = ["packages/contracts/src"];
/** Non-code files copied as is: T3 web's theme and Tailwind setup. */
const ASSETS = ["apps/web/src/index.css"];

const [tag, repo = path.join(process.env.HOME, "code/t3code")] = process.argv.slice(2);
if (!tag) throw new Error("usage: node scripts/sync-t3.mjs <tag> [path-to-t3code]");
const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "vendor/t3");

const src = mkdtempSync(path.join(tmpdir(), "t3-sync-"));
const archive = execFileSync("git", ["-C", repo, "archive", tag, "apps/web/src", "apps/web/gt.config.json", "apps/web/deps", "packages", "pnpm-workspace.yaml"], { maxBuffer: 1 << 30 });
execFileSync("tar", ["-x", "-C", src], { input: archive });

// @t3tools/* package name -> dir, and its exports map (subpath -> file).
const packages = new Map();
for (const dir of readdirSync(path.join(src, "packages"))) {
  const pj = path.join(src, "packages", dir, "package.json");
  if (!existsSync(pj)) continue;
  const json = JSON.parse(readFileSync(pj, "utf8"));
  const exports = new Map();
  for (const [key, value] of Object.entries(json.exports ?? {})) {
    const target = typeof value === "string" ? value : (value.default ?? value.import ?? value.types);
    if (target) exports.set(key, path.posix.join("packages", dir, target));
  }
  packages.set(json.name, { dir: `packages/${dir}`, json, exports });
}

const fileExists = (rel) => existsSync(path.join(src, rel));
function resolveSpec(spec, from) {
  let base;
  if (spec.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  else if (spec.startsWith("~/")) base = path.posix.join("apps/web/src", spec.slice(2));
  else {
    for (const [name, pkg] of packages) {
      if (spec !== name && !spec.startsWith(name + "/")) continue;
      const key = spec === name ? "." : "." + spec.slice(name.length);
      if (pkg.exports.has(key)) return pkg.exports.get(key);
      for (const [k, v] of pkg.exports) {
        if (k.endsWith("/*") && key.startsWith(k.slice(0, -1))) return v.replace("*", key.slice(k.length - 1));
      }
      throw new Error(`${from}: ${spec} is not exported by ${name}`);
    }
    return null; // npm package
  }
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) if (fileExists(cand) && !cand.endsWith("/")) return cand;
  throw new Error(`${from}: cannot resolve ${spec}`);
}

const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^;"']*?\s+from\s+)?["']([^"']+)["']/g;
const DYNAMIC = /import\(\s*["']([^"']+)["']\s*\)/g;
const files = new Set();
const npm = new Map();
const stack = [...ENTRIES];
while (stack.length) {
  const f = stack.pop();
  if (files.has(f)) continue;
  files.add(f);
  if (f.endsWith(".json")) continue;
  const text = readFileSync(path.join(src, f), "utf8");
  for (const re of [IMPORT, DYNAMIC]) {
    for (const m of text.matchAll(re)) {
      const target = resolveSpec(m[1], f);
      if (target) stack.push(target);
      else {
        const name = m[1].startsWith("@") ? m[1].split("/").slice(0, 2).join("/") : m[1].split("/")[0];
        if (!m[1].startsWith("node:")) npm.set(name, (npm.get(name) ?? new Set()).add(f));
      }
    }
  }
}
for (const f of ASSETS) files.add(f);
for (const dir of WHOLE) {
  for (const f of execFileSync("find", [dir, "-name", "*.ts", "!", "-name", "*.test.ts"], { cwd: src, encoding: "utf8" }).trim().split("\n")) files.add(f);
}

rmSync(out, { recursive: true, force: true });
for (const f of files) {
  mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
  copyFileSync(path.join(src, f), path.join(out, f));
}
// Trimmed package.json per vendored package: name and exports only, so pnpm links without installing.
const linked = {};
for (const [name, pkg] of packages) {
  if (![...files].some((f) => f.startsWith(pkg.dir + "/"))) continue;
  writeFileSync(path.join(out, pkg.dir, "package.json"), JSON.stringify({ name, private: true, type: "module", exports: pkg.json.exports }, null, 2) + "\n");
  linked[name] = `link:vendor/t3/${pkg.dir}`;
}
// Every vendored package is a root dependency, so imports between them resolve from node_modules.
const manifestPath = path.join(root, "package.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const deps = Object.fromEntries(Object.entries(manifest.dependencies ?? {}).filter(([name]) => !name.startsWith("@t3tools/")));
manifest.dependencies = Object.fromEntries(Object.entries({ ...deps, ...linked }).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
mkdirSync(path.join(out, "apps/web/deps"), { recursive: true });
for (const f of readdirSync(path.join(src, "apps/web/deps"))) if (f.endsWith(".tgz")) copyFileSync(path.join(src, "apps/web/deps", f), path.join(out, "apps/web/deps", f));
writeFileSync(path.join(out, "VERSION"), tag + "\n");

// Report what the copied code needs from npm, with T3's pinned versions where it pins them.
const workspace = readFileSync(path.join(src, "pnpm-workspace.yaml"), "utf8");
const pinned = (name) => workspace.match(new RegExp(`^\\s+"?${name.replace("/", "\\/")}"?: (\\S+)$`, "m"))?.[1];
const ours = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const have = { ...ours.dependencies, ...ours.devDependencies };
/** Packages replaced by a local stand-in (see scripts/build.mjs alias), so not installed. */
const SHIMMED = new Set(["@pierre/words"]);
let missing = 0;
for (const [name, from] of [...npm].sort()) {
  if (SHIMMED.has(name)) continue;
  const status = have[name] ?? have[`@types/${name}`] ? `have ${have[name] ?? have[`@types/${name}`]}` : (missing++, "MISSING");
  const pin = pinned(name);
  console.log(`${name.padEnd(28)} ${status}${pin ? `  (T3 pins ${pin})` : ""}  <- ${[...from][0]}${from.size > 1 ? ` +${from.size - 1}` : ""}`);
}
const effect = pinned("effect");
if (effect && have.effect !== effect) console.warn(`warning: T3 uses effect ${effect}, we have ${have.effect}`);
rmSync(src, { recursive: true, force: true });
console.log(`\nsynced ${files.size} files @ ${tag}${missing ? `; ${missing} npm packages missing` : ""}`);
