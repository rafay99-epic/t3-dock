// Injected into the T3 page by the proxy. Inside an editor webview the clipboard shortcuts
// never reach this iframe (the editor's Edit menu takes them), so they are handled here and
// the clipboard itself goes through the extension: webview relay <-> extension host.
(() => {
  if (window.parent === window) return;
  const isMac = /Mac/.test(navigator.platform);
  const send = (msg) => window.parent.postMessage({ t3dock: true, ...msg }, "*");

  const selectedText = () => {
    const el = document.activeElement;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      return el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
    }
    return String(window.getSelection() ?? "");
  };

  // Let the page's own copy/cut handlers run (e.g. the terminal), then relay what they produced.
  const copy = (cut) => {
    const type = cut ? "cut" : "copy";
    let text = "";
    const grab = (e) => {
      text = e.defaultPrevented ? (e.clipboardData?.getData("text/plain") ?? "") : selectedText();
    };
    window.addEventListener(type, grab);
    const fired = document.execCommand(type);
    window.removeEventListener(type, grab);
    if (!text) text = selectedText();
    if (cut && !fired) document.execCommand("delete");
    if (text) send({ type: "copy", text });
  };

  // A synthetic paste event goes through the page's real paste path (text and image attachments).
  const paste = ({ text, image }) => {
    const target = document.activeElement ?? document.body;
    const data = new DataTransfer();
    if (text) data.setData("text/plain", text);
    if (image) {
      const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
      data.items.add(new File([bytes], "pasted-image.png", { type: "image/png" }));
    }
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    if (target.dispatchEvent(event) && text) document.execCommand("insertText", false, text);
  };

  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || !(isMac ? e.metaKey : e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    const run = {
      v: () => !e.shiftKey && send({ type: "paste" }),
      c: () => copy(false),
      x: () => copy(true),
      a: () => document.execCommand("selectAll"),
      z: () => document.execCommand(e.shiftKey ? "redo" : "undo"),
    }[key];
    if (!run) return;
    e.preventDefault();
    run();
  });

  window.addEventListener("message", (e) => {
    if (e.source === window.parent && e.data?.t3dock === true && e.data.type === "paste") paste(e.data);
  });
})();
