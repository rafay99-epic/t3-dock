// Opens a page in headless Chrome over the DevTools protocol, waits in real time (so sockets to a
// live T3 server can connect), prints console output and saves a screenshot.
//   node test/live/screenshot.mjs <file.html> <out.png> [waitMs=8000] [width=1400] [height=900]
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [page, out, waitMs = "8000", width = "1400", height = "900"] = process.argv.slice(2);
if (!page || !out) throw new Error("usage: node test/live/screenshot.mjs <file.html> <out.png> [waitMs] [width] [height]");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const profile = mkdtempSync(path.join(tmpdir(), "t3dock-chrome-"));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  target = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).then((list) => list.find((t) => t.type === "page")).catch(() => undefined);
}
if (!target) throw new Error("Chrome did not start");

const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result);
    pending.delete(msg.id);
  } else if (msg.method === "Runtime.consoleAPICalled") {
    console.log(`[console.${msg.params.type}]`, msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 400));
  } else if (msg.method === "Runtime.exceptionThrown") {
    console.log("[exception]", msg.params.exceptionDetails.exception?.description?.slice(0, 600) ?? msg.params.exceptionDetails.text);
  } else if (msg.method === "Log.entryAdded") {
    console.log(`[log.${msg.params.entry.level}]`, msg.params.entry.text.slice(0, 300), msg.params.entry.url ?? "");
  }
});
const send = (method, params = {}) => new Promise((resolve) => {
  const n = ++id;
  pending.set(n, resolve);
  ws.send(JSON.stringify({ id: n, method, params }));
});

await send("Runtime.enable");
// Headless pages never have window focus, so :focus would never paint in screenshots without this.
await send("Emulation.setFocusEmulationEnabled", { enabled: true });
await send("Log.enable");
await send("Emulation.setDeviceMetricsOverride", { width: Number(width), height: Number(height), deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: "file://" + path.resolve(page) });
await sleep(Number(waitMs));
const shot = await send("Page.captureScreenshot", { format: "png" });
writeFileSync(out, Buffer.from(shot.data, "base64"));
console.log("saved", out);
ws.close();
chrome.kill();
await sleep(300);
rmSync(profile, { recursive: true, force: true });
