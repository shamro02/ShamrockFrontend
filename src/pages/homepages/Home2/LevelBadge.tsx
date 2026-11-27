import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient } from "../../../api/client";

/**
 * Home page header → the player's LEVEL (replaces the old "★ *****" pill). Signed in it shows the
 * tier icon, tier name, all-time Rank Points and a thin progress bar to the next tier; signed out it
 * keeps the masked look and a tap opens the login popup.
 *
 * A tap opens a small panel right below it: the whole level path Bronze → Silver → Gold → Platinum →
 * Diamond (done / current / locked) and how many RP to the next level. Closes
 * with a second tap, ✕, Esc or a tap anywhere else. The level comes from the server (all-time RP,
 * backEnd services/rankPoints.ts) and refreshes every minute and when the tab comes back.
 */

type TierKey = "bronze" | "silver" | "gold" | "platinum" | "diamond";
interface Level {
  rp: number;
  tier: { key: TierKey; label: string };
  next: { key: TierKey; label: string; at: number; needed: number } | null;
  progress: number;
  ladder: { key: TierKey; label: string; min: number }[];
}

const ICON: Record<TierKey, string> = { bronze: "🥉", silver: "🥈", gold: "🥇", platinum: "💠", diamond: "👑" };
/** pill / step colours per tier */
const TIER_GRAD: Record<TierKey, string> = {
  bronze: "from-[#e0a070] to-[#8a4a20]",
  silver: "from-[#f2f5fa] to-[#8e99ab]",
  gold: "from-[#ffe27a] to-[#c98a12]",
  platinum: "from-[#c8fbff] to-[#3aa8c8]",
  diamond: "from-[#e2c8ff] to-[#7a3cf0]",
};
const TIER_TEXT: Record<TierKey, string> = {
  bronze: "text-[#f0b080]",
  silver: "text-[#e6ecf5]",
  gold: "text-[#ffd84d]",
  platinum: "text-[#9ff0ff]",
  diamond: "text-[#d8b8ff]",
};
const rpFmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

/** The fixed size shared by the header's balance pill and this level pill, so both line up and
 * never change size (e.g. between "*****" and the balance). Sized for the balance's widest normal
 * value; at each breakpoint the heights match the header's other controls. */
export const HEADER_PILL_SIZE = "h-[30px] w-[142px] lg:h-[38px] lg:w-[186px] xl:h-[50px] xl:w-[225px]";

export function LevelBadge({ signedIn, onLoginNeeded }: { signedIn: boolean; onLoginNeeded: () => void }) {
  const [level, setLevel] = useState<Level | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    if (!signedIn) return;
    apiClient
      .get<Level>("/api/users/level", { timeout: 10000 })
      .then(({ data }) => setLevel(data))
      .catch(() => {});
  }, [signedIn]);

  useEffect(() => {
    setLevel(null);
    setOpen(false);
    if (!signedIn) return;
    load();
    const id = window.setInterval(load, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [signedIn, load]);

  // close on Esc / a tap anywhere outside
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    if (!signedIn) return onLoginNeeded();
    if (level) load(); // fresh numbers when opening
    setOpen((o) => !o);
  };

  const tierKey = level?.tier.key ?? "bronze";

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={signedIn ? (level ? `Your level: ${level.tier.label}, ${rpFmt(level.rp)} RP` : "Your level") : "Log in to see your level"}
        // the same fixed size as the balance pill next to it (HEADER_PILL_SIZE)
        className={`flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-400/40 bg-[#0a1230]/80 px-1.5 transition-colors hover:border-sky-300/80 lg:gap-2 lg:px-2.5 xl:gap-3 xl:rounded-xl xl:px-3 ${HEADER_PILL_SIZE}`}
      >
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-b text-[11px] shadow-[0_0_8px_rgba(255,255,255,0.25)] lg:h-6 lg:w-6 lg:text-sm xl:h-8 xl:w-8 xl:text-lg ${
            signedIn && level ? TIER_GRAD[tierKey] : "from-sky-300 to-blue-500"
          }`}
          aria-hidden
        >
          {signedIn && level ? ICON[tierKey] : <span className="text-[9px] text-white lg:text-xs xl:text-sm">★</span>}
        </span>
        {signedIn && level ? (
          <span className="flex min-w-0 flex-1 flex-col items-stretch leading-none">
            <span className={`truncate text-left text-[10px] font-black uppercase tracking-wide lg:text-xs xl:text-base ${TIER_TEXT[tierKey]}`}>{level.tier.label}</span>
            <span className="mt-0.5 flex min-w-0 items-center gap-1">
              <span className="shrink-0 font-stats text-[9px] font-bold tabular-nums text-white/85 lg:text-[11px] xl:text-sm">{rpFmt(level.rp)} RP</span>
              {/* progress to the next level — fills the rest of the pill */}
              <span className="h-1 min-w-[12px] flex-1 overflow-hidden rounded-full bg-white/15 xl:h-1.5">
                <span className={`block h-full rounded-full bg-gradient-to-r ${TIER_GRAD[tierKey]}`} style={{ width: `${Math.round(level.progress * 100)}%` }} />
              </span>
            </span>
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-center font-stats text-xs font-bold tracking-[0.25em] text-white lg:text-base xl:text-xl">*****</span>
        )}
      </button>

      {open && level && (
        <div
          role="dialog"
          aria-label="Level path"
          className="absolute left-0 top-full z-40 mt-2 w-[min(86vw,340px)] rounded-xl border border-cyan-300/70 bg-gradient-to-b from-[#1d3170] via-[#13214d] to-[#0a1230] p-3 text-white shadow-[0_0_24px_rgba(34,211,238,0.45),0_12px_30px_rgba(0,0,0,0.6)] lg:w-[380px] lg:p-4"
        >
          {/* little pointer */}
          <span className="absolute -top-1.5 left-6 h-3 w-3 rotate-45 border-l border-t border-cyan-300/70 bg-[#1d3170]" aria-hidden />
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider text-sky-200/80 lg:text-xs">Your level</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-sky-200/70 hover:text-white">
              ✕
            </button>
          </div>
          <p className="mt-1 flex items-baseline gap-2">
            <span className={`text-base font-black lg:text-lg ${TIER_TEXT[tierKey]}`}>
              {ICON[tierKey]} {level.tier.label}
            </span>
            <span className="font-stats text-xs font-bold text-white/80">{rpFmt(level.rp)} RP</span>
          </p>
          {level.next ? (
            <>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                <div className={`h-full rounded-full bg-gradient-to-r ${TIER_GRAD[tierKey]}`} style={{ width: `${Math.max(3, Math.round(level.progress * 100))}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-sky-100/85 lg:text-xs">
                <b className="text-[#fde047]">{rpFmt(level.next.needed)} RP</b> to {ICON[level.next.key]} {level.next.label}
              </p>
            </>
          ) : (
            <p className="mt-2 text-[11px] font-semibold text-[#fde047] lg:text-xs">Top level reached — you're a legend!</p>
          )}

          {/* the level path, bottom → top */}
          <ol className="mt-3 flex items-start justify-between">
            {level.ladder.map((t, i) => {
              const reached = level.rp >= t.min;
              const current = t.key === level.tier.key;
              return (
                <li key={t.key} className="relative flex flex-1 flex-col items-center">
                  {/* connector to the next step */}
                  {i < level.ladder.length - 1 && (
                    <span
                      className={`absolute left-1/2 top-[15px] h-[3px] w-full ${level.rp >= level.ladder[i + 1].min ? "bg-[#fde047]" : "bg-white/15"} lg:top-[17px]`}
                      aria-hidden
                    />
                  )}
                  <span
                    className={`relative z-10 flex h-[30px] w-[30px] items-center justify-center rounded-full border-2 text-sm lg:h-[34px] lg:w-[34px] lg:text-base ${
                      current
                        ? `border-[#fde047] bg-gradient-to-b ${TIER_GRAD[t.key]} shadow-[0_0_12px_rgba(253,224,71,0.75)]`
                        : reached
                          ? `border-white/60 bg-gradient-to-b ${TIER_GRAD[t.key]}`
                          : "border-white/15 bg-[#0a1436] opacity-60 grayscale"
                    }`}
                    aria-hidden
                  >
                    {ICON[t.key]}
                  </span>
                  <span className={`mt-1 text-[9px] font-bold uppercase lg:text-[10px] ${current ? TIER_TEXT[t.key] : reached ? "text-white/85" : "text-white/40"}`}>
                    {t.label}
                  </span>
                  <span className="text-[8px] text-white/45 lg:text-[9px]">{rpFmt(t.min)}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
