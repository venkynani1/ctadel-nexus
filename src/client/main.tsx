import "@fontsource/carlito/400.css";
import "@fontsource/carlito/700.css";
import "./globals.css";
import { createRoot } from "react-dom/client";
import { App } from "./app";

// After an update, a page that is still open may ask for a file that no longer exists.
window.addEventListener("vite:preloadError", () => location.reload());

createRoot(document.getElementById("root")!).render(<App />);
