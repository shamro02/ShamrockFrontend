import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./fonts.css";
import "./index.css";
import { installSpinLogQueue } from "./api/spinLogQueue";
import { installAudioUnlock } from "./games/shared/sound/soundEngine";

// Spin reports: one at a time in play order, and re-sent if they fail (api/spinLogQueue.ts).
installSpinLogQueue();
// Sound: unlocked by the player's first tap anywhere (the lobby included), so a game's music starts
// as soon as it opens, with no extra tap (games/shared/sound/soundEngine.ts).
installAudioUnlock();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
