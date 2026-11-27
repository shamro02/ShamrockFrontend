import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Megaphone, X } from "lucide-react";
import type { PlayerAnnouncement } from "../api/announcementsApi";

/**
 * The player's announcements popup (home page → megaphone). Same design as the profile popup
 * (PlayerProfileModal): navy gradient panel, cyan glow border, gold serif title, ✕ / Esc / tap
 * outside to close; sized from its own width (`cqw`, capped by the screen height) so it fits every
 * screen, and `force-landscape-wrapper` turns it with the lobby on phones held upright.
 *
 * Lists the player's own Vendor's announcements, newest first; unread ones carry a "NEW" (or
 * "UPDATED" when edited since) tag. Opening it marks them read (Home2Page → markAllRead).
 */

const SERIF = "[font-family:Ultra,Georgia,serif]";

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function AnnouncementsModal({
  announcements,
  loaded,
  onClose,
  onClear,
}: {
  announcements: PlayerAnnouncement[];
  loaded: boolean;
  onClose: () => void;
  /** "Clear": hide all shown announcements for this player for good (rejects if not saved) */
  onClear: () => Promise<void>;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const pressStartedOutside = useRef(false);
  // "Clear" → a small confirm in the popup, so one stray tap can't wipe them
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearError, setClearError] = useState(false);

  const doClear = async () => {
    setClearing(true);
    setClearError(false);
    try {
      await onClear();
      setConfirming(false);
    } catch {
      setClearError(true);
    } finally {
      setClearing(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const outside = (target: EventTarget) => !frameRef.current?.contains(target as Node);

  // Rendered at the end of <body> like the profile popup (the lobby box is itself turned 90° on
  // upright phones; this popup turns itself).
  return createPortal(
    <div
      className="force-landscape-wrapper fixed inset-0 z-[10050] overflow-y-auto bg-[#02040d]/75 backdrop-blur-[3px] [container-type:size]"
      onPointerDown={(e) => {
        pressStartedOutside.current = outside(e.target);
      }}
      onClick={(e) => {
        if (pressStartedOutside.current && outside(e.target)) onClose();
      }}
    >
      <div className="flex min-h-full items-center justify-center p-3">
        <div className="w-[min(94cqw,max(300px,min(680px,calc((100cqh-24px)*1.42))))] [container-type:inline-size]">
          <div
            ref={frameRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="announcements-title"
            className="rounded-[3cqw] border-[max(2px,0.35cqw)] border-cyan-300/80 bg-gradient-to-b from-[#1d3170] via-[#13214d] to-[#0a1230] px-[1.4cqw] pb-[1.4cqw] shadow-[0_0_28px_rgba(34,211,238,0.45),inset_0_2px_0_rgba(255,255,255,0.18)]"
          >
            {/* ---- header: title + close ---- */}
            <div className="relative flex items-center justify-center pb-[1.4cqw] pt-[1.6cqw]">
              <h2
                id="announcements-title"
                className={`${SERIF} bg-gradient-to-b from-[#fff6c7] via-[#fcd34d] to-[#d97706] bg-clip-text text-[5.2cqw] leading-none tracking-[0.04em] text-transparent [filter:drop-shadow(0_0.35cqw_0_#5b2a06)_drop-shadow(0_0_0.8cqw_rgba(250,204,21,0.45))]`}
              >
                ANNOUNCEMENTS
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="absolute right-[0.8cqw] top-1/2 flex h-[max(28px,5.6cqw)] w-[max(28px,5.6cqw)] -translate-y-1/2 items-center justify-center text-sky-200/85 transition-colors [filter:drop-shadow(0_0.25cqw_0_rgba(0,0,0,0.55))] hover:text-white"
              >
                <X strokeWidth={4.5} className="h-full w-full" />
              </button>
            </div>

            {/* ---- "Clear" link (+ its confirm) — only when there's something to clear ---- */}
            {loaded && announcements.length > 0 && (
              <div className="flex min-h-[max(24px,4cqw)] items-center justify-end gap-[1.6cqw] px-[1cqw] pb-[0.8cqw] text-[max(12px,2cqw)] font-bold">
                {clearError && <span className="mr-auto text-rose-300">Couldn't clear — try again</span>}
                {confirming ? (
                  <>
                    <span className="text-sky-100/90">Clear all announcements?</span>
                    <button
                      type="button"
                      onClick={doClear}
                      disabled={clearing}
                      className="rounded-full bg-gradient-to-b from-[#ff5a5a] to-[#d61f1f] px-[1.6cqw] py-[0.4cqw] text-white shadow-[0_0_1cqw_rgba(255,60,60,0.5)] hover:brightness-110 disabled:opacity-60"
                    >
                      {clearing ? "Clearing…" : "Clear"}
                    </button>
                    <button type="button" onClick={() => setConfirming(false)} disabled={clearing} className="text-sky-200/80 underline-offset-2 hover:text-white hover:underline">
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setClearError(false);
                      setConfirming(true);
                    }}
                    className="text-cyan-300 underline-offset-2 hover:text-white hover:underline"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}

            {/* ---- dark inner panel: the list (scrolls when long) ---- */}
            <div className="max-h-[min(62cqw,calc(100cqh-170px))] min-h-[22cqw] overflow-y-auto overscroll-contain rounded-[2.4cqw] border border-sky-400/25 bg-[#050a1e] p-[2.4cqw] shadow-[inset_0_0.4cqw_1.4cqw_rgba(0,0,0,0.65)] [scrollbar-color:#38bdf8_transparent] [scrollbar-width:thin]">
              {!loaded ? (
                <p className="py-[6cqw] text-center text-[max(13px,2.4cqw)] font-semibold text-sky-200/70">Loading…</p>
              ) : announcements.length === 0 ? (
                <div className="flex flex-col items-center gap-[1.6cqw] py-[5cqw] text-center">
                  <Megaphone className="h-[max(32px,7cqw)] w-[max(32px,7cqw)] text-sky-300/50" />
                  <p className="text-[max(13px,2.5cqw)] font-semibold text-sky-100/80">No announcements yet.</p>
                </div>
              ) : (
                <ul className="flex flex-col gap-[1.6cqw]">
                  {announcements.map((a) => (
                    <li
                      key={a.id}
                      className={`rounded-[1.6cqw] border px-[2.4cqw] py-[1.8cqw] ${
                        a.unread
                          ? "border-[#fcd34d]/70 bg-gradient-to-b from-[#1e3a8a]/90 to-[#14286a]/90 shadow-[0_0_1.4cqw_rgba(252,211,77,0.25)]"
                          : "border-sky-400/30 bg-gradient-to-b from-[#16285e]/80 to-[#0f1d48]/80"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-[1.6cqw]">
                        <h3 className="min-w-0 break-words text-[max(14px,2.7cqw)] font-bold leading-snug text-white">{a.title}</h3>
                        {a.unread && (
                          <span className="shrink-0 rounded-full bg-gradient-to-b from-[#ff5a5a] to-[#d61f1f] px-[1.2cqw] py-[0.3cqw] text-[max(10px,1.7cqw)] font-black uppercase tracking-wide text-white shadow-[0_0_1cqw_rgba(255,60,60,0.6)]">
                            {a.editedAt ? "Updated" : "New"}
                          </span>
                        )}
                      </div>
                      <p className="mt-[0.4cqw] text-[max(11px,1.8cqw)] font-semibold text-sky-200/70">
                        {when(a.createdAt)}
                        {a.editedAt && <> · edited {when(a.editedAt)}</>}
                      </p>
                      <p className="mt-[1cqw] whitespace-pre-wrap break-words text-[max(13px,2.3cqw)] leading-relaxed text-sky-50/95">{a.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
