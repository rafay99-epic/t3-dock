// Runs inside each gallery page before panel.js (build.mjs inlines it after `window.SCENARIO = ...`).
// Stands in for the VS Code webview API: replays the scenario's host messages when the panel says
// "ready", answers intents per the scenario's replies, then performs its actions (clicks, typing,
// attached images). Problems are logged with console.error so build.mjs can report them.
(() => {
  const scenario = window.SCENARIO;
  const post = (message) => window.postMessage(message, "*");
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const fail = (what) => console.error(`[gallery] ${what}`);

  function uploadEvent(intent, outcome) {
    if (outcome.status !== "ready") return { kind: "upload", localId: intent.localId, ...outcome };
    const image = { attachmentId: `att-${intent.localId.slice(0, 8)}`, name: intent.name, mimeType: intent.mimeType, sizeBytes: Math.round(intent.dataBase64.length * 0.75) };
    return { kind: "upload", localId: intent.localId, status: "ready", image };
  }

  function reply(intent) {
    for (const r of scenario.replies ?? []) {
      if (r.on !== intent.type) continue;
      if (r.send) for (const message of r.send) post(message);
      if (r.uploads) {
        const outcome = r.uploads[intent.name];
        if (outcome) post({ type: "composer", event: uploadEvent(intent, outcome) });
      }
      if ("result" in r) post({ type: "composer", event: { kind: "result", clientId: intent.clientId, error: r.result } });
    }
  }

  window.acquireVsCodeApi = () => ({
    postMessage(intent) {
      if (intent.type === "log") {
        if (intent.level === "error") console.error(`[panel log] ${intent.message}`);
        else if (intent.level === "warn") console.warn(`[panel log] ${intent.message}`);
        return;
      }
      if (intent.type === "ready") {
        for (const message of scenario.messages) post(message);
        setTimeout(run, 400);
        return;
      }
      setTimeout(() => reply(intent), 30);
    },
  });

  const find = (selector, text) => {
    const all = [...document.querySelectorAll(selector)];
    return text === undefined ? all : all.filter((el) => el.textContent.includes(text));
  };

  /** Sets a React-controlled input's value the way typing does. */
  function fill(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }

  /** A small fake screenshot (a UI mock with the file name on it) as a PNG File. */
  function fakeImage(name, index) {
    const canvas = document.createElement("canvas");
    canvas.width = 480;
    canvas.height = 300;
    const g = canvas.getContext("2d");
    const hues = [212, 152, 28, 280, 350];
    const hue = hues[index % hues.length];
    g.fillStyle = `hsl(${hue} 30% 14%)`;
    g.fillRect(0, 0, 480, 300);
    g.fillStyle = `hsl(${hue} 40% 22%)`;
    g.fillRect(0, 0, 480, 34);
    g.fillRect(0, 34, 110, 266);
    g.fillStyle = `hsl(${hue} 70% 60%)`;
    for (let i = 0; i < 5; i++) g.fillRect(130, 60 + i * 34, 140 + ((i * 53) % 180), 14);
    g.fillRect(380, 240, 80, 28);
    g.fillStyle = "#fff";
    g.font = "bold 18px -apple-system, sans-serif";
    g.fillText(name, 12, 23);
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(new File([blob], name, { type: "image/png" })), "image/png"));
  }

  async function perform(a) {
    if ("wait" in a) return sleep(a.wait);
    if ("post" in a) {
      for (const message of a.post) post(message);
      return;
    }
    if ("js" in a) return new Function(a.js)();
    if ("click" in a) {
      const els = find(a.click, a.text);
      if (els.length === 0) return fail(`nothing to click: ${a.click}${a.text ? ` with "${a.text}"` : ""}`);
      for (const el of a.all ? els : [els[0]]) {
        el.click();
        await sleep(80);
      }
      return;
    }
    if ("fill" in a) {
      const [el] = find(a.fill);
      if (!el) return fail(`nothing to fill: ${a.fill}`);
      return fill(el, a.value);
    }
    if ("images" in a) {
      const input = document.querySelector(`${a.into ?? ".composer"} input[type=file]`);
      if (!input) return fail(`no file input in ${a.into ?? ".composer"}`);
      const transfer = new DataTransfer();
      for (const [i, name] of a.images.entries()) transfer.items.add(await fakeImage(name, i));
      input.files = transfer.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return sleep(300);
    }
    if ("expandSelect" in a) {
      // Native select popups never reach a headless screenshot: show the options as an open list,
      // floating above the select where the popup would be.
      const [el] = find(a.expandSelect);
      if (!el) return fail(`no select: ${a.expandSelect}`);
      el.size = el.options.length;
      el.focus();
      Object.assign(el.style, { position: "absolute", bottom: "34px", zIndex: "20", height: "auto", minWidth: "150px", boxShadow: "0 4px 12px var(--vscode-widget-shadow)" });
      if (el.parentElement) el.parentElement.style.position = "relative";
      return;
    }
    fail(`unknown action ${JSON.stringify(a)}`);
  }

  async function run() {
    for (const action of scenario.actions ?? []) {
      try {
        await perform(action);
      } catch (e) {
        fail(`action ${JSON.stringify(action)} threw: ${e instanceof Error ? e.message : String(e)}`);
      }
      await sleep(200);
    }
    if (!document.querySelector("#root > *")) fail("the panel rendered nothing");
    document.title = "gallery:done";
  }
})();
