import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { onHostMessage, send } from "./bridge.ts";
import { apply } from "./store.ts";

window.addEventListener("error", (e) => send({ type: "log", level: "error", message: e.error instanceof Error ? (e.error.stack ?? e.error.message) : e.message }));
window.addEventListener("unhandledrejection", (e) => send({ type: "log", level: "error", message: e.reason instanceof Error ? (e.reason.stack ?? e.reason.message) : String(e.reason) }));

onHostMessage(apply);
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
send({ type: "ready" });
