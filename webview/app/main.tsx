import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { toHost } from "./host.ts";

// Uncaught errors go to the T3 Dock output log; webview consoles are hard to reach.
window.addEventListener("error", (e) => toHost({ type: "error", message: e.error instanceof Error ? (e.error.stack ?? e.error.message) : e.message }));
window.addEventListener("unhandledrejection", (e) => toHost({ type: "error", message: e.reason instanceof Error ? (e.reason.stack ?? e.reason.message) : String(e.reason) }));

// T3's dark theme is the .dark class on <html>; VS Code marks the editor theme on <body>
// (vscode-light, vscode-dark, vscode-high-contrast, vscode-high-contrast-light) and updates it live.
const syncTheme = () => {
  const body = document.body.classList;
  const dark = body.contains("vscode-dark") || (body.contains("vscode-high-contrast") && !body.contains("vscode-high-contrast-light"));
  // Outside VS Code (the live preview) there's no theme class: keep T3's dark look.
  const themed = body.contains("vscode-light") || body.contains("vscode-dark") || body.contains("vscode-high-contrast");
  document.documentElement.classList.toggle("dark", dark || !themed);
};
syncTheme();
new MutationObserver(syncTheme).observe(document.body, { attributes: true, attributeFilter: ["class"] });

const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
