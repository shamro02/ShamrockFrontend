import { useEffect, useState } from "react";
import { hasConnectionIssue, onConnectionIssue } from "../api/connectionWatch";

/**
 * The "Internet connection issue. / Please reload" card, over everything, raised by
 * api/connectionWatch.ts. The Reload button reloads the page (spins are settled by the server, so
 * nothing is lost).
 *
 * Rendered in two places:
 *   - placement "game": inside GamePage's rotating box, so on a phone held sideways the card turns
 *     with the game instead of showing up sideways;
 *   - placement "page": in its own React root (main.tsx), for every other page — and as the
 *     fallback when the app itself fell over (e.g. a game's code didn't download), which takes the
 *     game page down with it. It stays hidden while a "game" card is on screen.
 *
 * Inline styles on purpose: it must look right even if the site's stylesheet failed to load.
 */

let gameCards = 0;
const gameCardListeners = new Set<() => void>();
const setGameCards = (n: number) => {
  gameCards = n;
  for (const fn of gameCardListeners) fn();
};

export function ConnectionIssueCard({ placement }: { placement: "game" | "page" }) {
  const [issue, setIssue] = useState(hasConnectionIssue);
  const [hiddenForGame, setHiddenForGame] = useState(placement === "page" && gameCards > 0);

  useEffect(() => onConnectionIssue(() => setIssue(true)), []);

  useEffect(() => {
    if (placement === "game") {
      setGameCards(gameCards + 1);
      return () => setGameCards(gameCards - 1);
    }
    const update = () => setHiddenForGame(gameCards > 0);
    gameCardListeners.add(update);
    update();
    return () => void gameCardListeners.delete(update);
  }, [placement]);

  if (!issue || hiddenForGame) return null;

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="connection-issue-title" aria-describedby="connection-issue-text" className="cic-backdrop">
      <style>{CARD_CSS}</style>
      <div className="cic-card">
        <div className="cic-icon" aria-hidden>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 2l20 20" />
            <path d="M8.5 16.5a5 5 0 0 1 7 0" />
            <path d="M5 12.86a10 10 0 0 1 5.17-2.69" />
            <path d="M19 12.86a10 10 0 0 0-2.01-1.48" />
            <path d="M2 8.82a15 15 0 0 1 4.18-2.65" />
            <path d="M22 8.82a15 15 0 0 0-11.29-3.76" />
            <path d="M12 20h.01" />
          </svg>
        </div>
        <h2 id="connection-issue-title" className="cic-title">
          Internet connection issue.
        </h2>
        <p id="connection-issue-text" className="cic-text">
          Please reload
        </p>
        <button type="button" autoFocus className="cic-button" onClick={() => window.location.reload()}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
          Reload
        </button>
      </div>
    </div>
  );
}

/** Its own small stylesheet (class names prefixed "cic-"), so the card looks right even when the
 * site's stylesheet didn't load. */
const CARD_CSS = `
.cic-backdrop {
  position: fixed; inset: 0; z-index: 2147483000;
  display: flex; align-items: center; justify-content: center; padding: 24px;
  background: rgba(3, 7, 18, 0.72);
  -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
  font-family: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  animation: cic-fade 180ms ease-out;
}
.cic-card {
  box-sizing: border-box; width: 100%; max-width: 360px;
  padding: 28px 28px 24px; border-radius: 16px;
  background: linear-gradient(180deg, #161b26 0%, #10141d 100%);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.04);
  text-align: center; color: #e6e8ec;
  animation: cic-rise 220ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.cic-icon {
  width: 48px; height: 48px; margin: 0 auto 18px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  color: #f5b544; background: rgba(245, 181, 68, 0.1);
  box-shadow: 0 0 0 6px rgba(245, 181, 68, 0.05);
}
.cic-title { margin: 0; font-size: 17px; font-weight: 600; letter-spacing: -0.01em; color: #f3f4f6; }
.cic-text { margin: 6px 0 24px; font-size: 14px; line-height: 1.5; color: #9aa3b2; }
.cic-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; height: 44px; padding: 0 16px; border: 0; border-radius: 10px;
  background: #f5b544; color: #1a1305;
  font: inherit; font-size: 15px; font-weight: 600; cursor: pointer;
  transition: background-color 120ms ease, transform 120ms ease;
}
.cic-button:hover { background: #f8c463; }
.cic-button:active { transform: scale(0.98); }
.cic-button:focus-visible { outline: 2px solid rgba(245, 181, 68, 0.6); outline-offset: 3px; }
@keyframes cic-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes cic-rise { from { opacity: 0; transform: translateY(8px) scale(0.98); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .cic-backdrop, .cic-card { animation: none; } }
`;
