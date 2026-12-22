import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./fonts.css";
import "./index.css";
import { installSpinLogQueue } from "./api/spinLogQueue";
import { installAudioUnlock } from "./games/shared/sound/soundEngine";
import { installConnectionWatch } from "./api/connectionWatch";
import { ConnectionIssueCard } from "./components/ConnectionIssueCard";

// Spin reports: one at a time in play order, and re-sent if they fail (api/spinLogQueue.ts).
installSpinLogQueue();
// Sound: unlocked by the player's first tap anywhere (the lobby included), so a game's music starts
// as soon as it opens, with no extra tap (games/shared/sound/soundEngine.ts).
installAudioUnlock();

// A bad internet connection, or game graphics that couldn't load: the "Internet connection issue /
// Please reload" card (api/connectionWatch.ts).
installConnectionWatch();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// The card's own root, apart from the app's: it still shows if the app itself fell over (a page's code
// failing to download takes the whole app down). Game pages show theirs inside the game instead.
const connectionIssueRoot = document.createElement("div");
document.body.appendChild(connectionIssueRoot);
createRoot(connectionIssueRoot).render(<ConnectionIssueCard placement="page" />);
