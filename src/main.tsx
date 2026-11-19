import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./fonts.css";
import "./index.css";
import { installSpinLogQueue } from "./api/spinLogQueue";

// Spin reports: one at a time in play order, and re-sent if they fail (api/spinLogQueue.ts).
installSpinLogQueue();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
