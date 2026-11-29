import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

// T3 web's dark theme is the .dark class on <html>.
document.documentElement.classList.add("dark");
const root = document.getElementById("root");
if (root) createRoot(root).render(<App />);
