import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { toHost } from "./host.ts";

// Uncaught errors go to the T3 Dock output log; webview consoles are hard to reach.
window.addEventListener("error", (e) => toHost({ type: "error", message: e.error instanceof Error ? (e.error.stack ?? e.error.message) : e.message }));
window.addEventListener("unhandledrejection", (e) => toHost({ type: "error", message: e.reason instanceof Error ? (e.reason.stack ?? e.reason.message) : String(e.reason) }));

// T3 web's dark theme is the .dark class on <html>.
document.documentElement.classList.add("dark");
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
