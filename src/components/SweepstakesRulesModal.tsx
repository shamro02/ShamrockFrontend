import { type TransitionEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * "SWEEPSTAKES RULES" — the software disclaimer a player agrees to before playing (Home2Page shows it
 * once per player after they sign in). Navy panel in a gold frame, a gold ribbon on top, the rules in
 * a dark inner box (it scrolls when the screen is small), and two glossy gold pills: "No, thanks"
 * (signs the player out) and "I agree".
 *
 * An "I agree" lasts RULES_REPEAT_MS (7 days): after that the player is asked again.
 *
 * Sized from its own container like the other lobby popups (AnnouncementsModal): `cqw` units capped
 * by the screen height, so it fits phones, tablets and desktops; `force-landscape-wrapper` turns it
 * with the lobby on phones held upright. There's no ✕, Esc or tap-outside: the player must choose.
 *
 * The site address in rule (5) is the one the game is running on (see officialSiteUrl), so it's
 * right on every deploy without a change.
 *
 * `view` mode (the lobby's rules button, RulesButton in Home2Page): the same panel just to read,
 * with one "Close" pill (Esc and a tap outside close it too); it fades / scales in and out
 * (index.css .rules-view-*). Nothing is recorded and nobody is signed out.
 */

/** Bump when the rules text changes: every player is asked to agree again. */
export const RULES_VERSION = 1;

const storageKey = (userId: string) => `ts-sweepstakes-rules:v${RULES_VERSION}:${userId}`;

/** How long an "I agree" lasts before the rules are shown again: 7 days. */
export const RULES_REPEAT_MS = 7 * 24 * 60 * 60 * 1000;

/** When this player last agreed to the current rules on this device (ms), or null. */
function agreedAt(userId: string): number | null {
  try {
    const t = Date.parse(localStorage.getItem(storageKey(userId)) ?? "");
    return Number.isFinite(t) ? t : null;
  } catch {
    return null;
  }
}

/** How long this player's "I agree" still lasts (ms); 0 = show the rules now. */
export function rulesAgreementLeft(userId: string, now = Date.now()): number {
  const at = agreedAt(userId);
  if (at === null || at > now) return 0; // never agreed, or a clock set back: ask
  return Math.max(0, at + RULES_REPEAT_MS - now);
}

function rememberAgreed(userId: string) {
  try {
    localStorage.setItem(storageKey(userId), new Date().toISOString());
  } catch {
    // private mode / storage blocked: they'll be asked again next time
  }
}

/** The official sites; any other address (a local or test copy) shows itself. */
const OFFICIAL_HOSTS = ["theshamrockspin.com", "gamefron.dexacode.online"];

/** The address players should use: the official site this copy runs on ("www." dropped). */
export function officialSiteUrl(): string {
  const host = window.location.hostname.replace(/^www\./, "");
  if (OFFICIAL_HOSTS.includes(host)) return `https://${host}`;
  return window.location.origin;
}

const SERIF = "[font-family:Ultra,Georgia,serif]";

/** A glossy gold pill, like the rest of the lobby's buttons. */
const PILL =
  "relative flex h-[max(32px,7.4cqw)] w-[max(110px,24cqw)] items-center justify-center overflow-hidden rounded-full border-[max(2px,0.35cqw)] border-[#fff1b8] bg-gradient-to-b from-[#ffe58a] via-[#f7b52c] to-[#d9700c] text-[max(14px,3.2cqw)] font-black text-[#5b2406] shadow-[0_0.5cqw_0_#8a3c07,0_0_1.6cqw_rgba(250,204,21,0.45)] transition [text-shadow:0_1px_0_rgba(255,240,200,0.7)] hover:brightness-110 active:translate-y-[0.3cqw] active:shadow-[0_0.2cqw_0_#8a3c07] focus:outline-none focus-visible:ring-[max(2px,0.4cqw)] focus-visible:ring-white/80";

/** Longest the read-only popup waits for its slide-out (index.css .rules-view-out) before it goes —
 *  normally it goes as soon as the slide ends; this is the fallback (e.g. reduced motion: no slide). */
const VIEW_CLOSE_FALLBACK_MS = 500;

/**
 * The rules tab: a navy "D" on the right screen edge, in the gap beside the lobby footer (the footer
 * is inset by mx-12 / lg:mx-16 / xl:mx-24), with a thin gold rim and three fixed chevrons in one
 * gradient, pale gold → bright yellow toward the tip. "open" (in the lobby) points left «: it pulls
 * the rules in from the right; "close" (drawn by the open popup in the very same spot, while the
 * lobby's one is hidden) points right »: it sends them back. Styles: index.css .rules-tab.
 */
export function RulesTab({ direction, hidden = false, onClick }: { direction: "open" | "close"; hidden?: boolean; onClick: () => void }) {
  const open = direction === "open";
  const uid = useId().replace(/:/g, "");
  const gradient = `rules-tab-gold-${uid}`;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={open ? "Open the sweepstakes rules" : "Close the sweepstakes rules"}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      className={`rules-tab ${open ? "rules-tab-open" : "rules-tab-close"} ${hidden ? "invisible" : ""} absolute right-0 z-20 h-8 w-7 rounded-l-full bottom-[calc(env(safe-area-inset-bottom)+14px)] lg:h-12 lg:w-[38px] lg:bottom-[calc(env(safe-area-inset-bottom)+24px)] xl:h-[60px] xl:w-[52px] xl:bottom-[calc(env(safe-area-inset-bottom)+26px)]`}
    >
      {/* the "Rules" tooltip: above the tab on hover / keyboard focus (index.css .rules-tab-tip) */}
      <span aria-hidden className="rules-tab-tip pointer-events-none absolute bottom-full right-1 mb-2 whitespace-nowrap rounded-md border border-[#e9b949]/70 bg-[#0a1230]/95 px-2 py-0.5 text-[11px] font-bold leading-5 text-white shadow-[0_4px_12px_rgba(0,0,0,0.5)] lg:text-xs xl:mb-2.5 xl:px-2.5 xl:text-sm">
        Rules
      </span>
      {/* a pure red "i" badge (information) on the upper-left bend of the round edge, where the top
          border starts to curve. A square as tall as the tab whose centre is the centre of that half
          circle (radius 50 of 100): the badge sits on that rim, at the 45° point (about 15, 15) */}
      <svg viewBox="0 0 100 100" aria-hidden className="rules-tab-badge pointer-events-none absolute left-0 top-0 z-10 aspect-square h-full overflow-visible">
        <circle cx="15" cy="13" r="19" fill="#ff0000" />
        <circle cx="15" cy="3.5" r="3.4" fill="#ffffff" />
        <rect x="11.9" y="9.5" width="6.2" height="15" rx="3.1" fill="#ffffff" />
      </svg>
      {/* the tab itself (navy, gold rim, chevrons): a little see-through (index.css .rules-tab-face);
          the red "i" badge is faded the same way */}
      <span className="rules-tab-face absolute inset-0 flex items-center justify-center rounded-l-full border-y-[1.5px] border-l-[1.5px] pl-1 lg:border-y-2 lg:border-l-2 xl:pl-1.5">
      {/* drawn pointing right »; the "open" tab shows it mirrored « */}
      <svg viewBox="0 0 34 18" aria-hidden className={`h-[10px] w-[17px] overflow-visible lg:h-[13px] lg:w-6 xl:h-4 xl:w-[30px] ${open ? "-scale-x-100" : ""}`}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="34" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#f3e2ad" />
            <stop offset="0.5" stopColor="#f8cf4f" />
            <stop offset="1" stopColor="#ffd000" />
          </linearGradient>
        </defs>
        <path
          d="M3 3 L10 9 L3 15 M13 3 L20 9 L13 15 M23 3 L30 9 L23 15"
          fill="none"
          stroke={`url(#${gradient})`}
          strokeWidth={3.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      </span>
    </button>
  );
}

type RulesProps =
  /** the required agreement (shown by Home2Page): "No, thanks" / "I agree", no other way out */
  | { userId: string; onAgree: () => void; onDecline: () => void; view?: false }
  /** opened from the lobby's rules button: just reading, closes with Close / Esc / a tap outside */
  | { view: true; onClose: () => void };

export function SweepstakesRulesModal(props: RulesProps) {
  const site = officialSiteUrl();
  const view = props.view === true;
  const [closing, setClosing] = useState(false);
  // read-only: the panel is first drawn off screen to the right; the slide starts only after that
  // first frame is on screen, so building the popup never eats into the slide (no jump at the start)
  const [shown, setShown] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const closeButton = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef<(() => void) | null>(props.view ? props.onClose : null);
  onCloseRef.current = props.view ? props.onClose : null;

  // the lobby behind doesn't scroll while the rules are up
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
      window.clearTimeout(closeTimer.current);
    };
  }, []);

  // read-only: gone once the slide-out has ended (the fallback timer covers "no animation")
  const finishClose = useCallback(() => {
    window.clearTimeout(closeTimer.current);
    onCloseRef.current?.();
  }, []);

  const close = useCallback(() => {
    if (!onCloseRef.current || closing) return;
    setClosing(true);
    closeTimer.current = window.setTimeout(finishClose, VIEW_CLOSE_FALLBACK_MS);
  }, [closing, finishClose]);

  useEffect(() => {
    if (!view) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        setShown(true);
        // no slide (reduced motion): no transitionend either — focus Close straight away
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) closeButton.current?.focus({ preventScroll: true });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [view]);

  useEffect(() => {
    if (!view) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, close]);

  // read-only: the slide-in / slide-out of the panel has ended. Focus Close only now (focusing it
  // mid-slide makes the browser scroll toward it — the panel jumps); after the slide-out: gone.
  const onPanelTransitionEnd = (e: TransitionEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.propertyName !== "transform") return;
    if (closing) finishClose();
    else closeButton.current?.focus({ preventScroll: true });
  };

  const agree = () => {
    if (props.view) return;
    rememberAgreed(props.userId);
    props.onAgree();
  };

  return createPortal(
    <div
      className={
        view
          ? // read-only: the dim backdrop (fades, no blur — cheap to animate), the panel in its own
            // scroll box that never scrolls sideways (slides in from the right), the » tab on top
            `force-landscape-wrapper fixed inset-0 z-[10080] overflow-hidden [container-type:size] ${closing ? "rules-view-out" : shown ? "rules-view-in" : ""}`
          : "force-landscape-wrapper fixed inset-0 z-[10080] overflow-y-auto bg-[#02040d]/80 backdrop-blur-[3px] [container-type:size]"
      }
    >
      {view && <div aria-hidden className="rules-view-backdrop absolute inset-0 bg-[#02040d]/80" />}
      <div className={view ? "absolute inset-0 overflow-y-auto overflow-x-hidden overscroll-contain" : "contents"}>
      {/* read-only: a tap on the dim area around the panel closes it */}
      <div className="flex min-h-full items-center justify-center p-2 sm:p-3" onClick={view ? (e) => e.target === e.currentTarget && close() : undefined}>
        <div
          className={`w-[min(96cqw,max(300px,min(940px,calc((100cqh-24px)*1.9))))] [container-type:inline-size] ${view ? "rules-view-panel" : ""}`}
          onTransitionEnd={view ? onPanelTransitionEnd : undefined}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="rules-title"
            aria-describedby="rules-text"
            className="relative mt-[3cqw] rounded-[2cqw] border-[max(2px,0.4cqw)] border-[#e9b949] bg-gradient-to-b from-[#1b2d63] via-[#111f48] to-[#0a1230] p-[1cqw] shadow-[0_0_3cqw_rgba(233,185,73,0.35),inset_0_0.2cqw_0_rgba(255,255,255,0.15)]"
          >
            {/* the thin inner gold line of the frame */}
            <div className="pointer-events-none absolute inset-[0.8cqw] rounded-[1.4cqw] border border-[#e9b949]/45" />

            {/* ---- the gold ribbon on the top edge ---- */}
            <div className="absolute left-1/2 top-0 z-10 flex -translate-x-1/2 -translate-y-1/2 items-center">
              <span className="h-[max(10px,2cqw)] w-[max(10px,2cqw)] rotate-45 rounded-[0.3cqw] border border-[#fff1b8] bg-gradient-to-br from-[#ffe58a] to-[#c8891a] shadow-[0_0_1cqw_rgba(250,204,21,0.6)]" />
              <h2
                id="rules-title"
                className={`${SERIF} -mx-[0.4cqw] whitespace-nowrap rounded-[1cqw] border-[max(1.5px,0.3cqw)] border-[#fff1b8] bg-gradient-to-b from-[#ffe58a] via-[#f5c542] to-[#c8891a] px-[3cqw] py-[0.7cqw] text-[max(12px,2.5cqw)] leading-none tracking-[0.06em] text-[#4a2305] shadow-[0_0.4cqw_0_#7a4a0c,0_0_1.6cqw_rgba(250,204,21,0.5)]`}
              >
                SWEEPSTAKES RULES
              </h2>
              <span className="h-[max(10px,2cqw)] w-[max(10px,2cqw)] rotate-45 rounded-[0.3cqw] border border-[#fff1b8] bg-gradient-to-br from-[#ffe58a] to-[#c8891a] shadow-[0_0_1cqw_rgba(250,204,21,0.6)]" />
            </div>

            <div className="relative px-[3.4cqw] pb-[2.2cqw] pt-[4cqw]">
              {/* ---- the rules ---- */}
              <p className="mb-[1.2cqw] text-center text-[max(12px,2.4cqw)] font-bold leading-tight text-white">
                <span className="font-black text-[#ff4d4d] [text-shadow:0_0_0.8cqw_rgba(255,77,77,0.45)]">NO PURCHASE NECESSARY.</span> Void where prohibited by law.
              </p>
              <div
                id="rules-text"
                tabIndex={0}
                className="max-h-[max(150px,calc(100cqh-18cqw-84px))] space-y-[0.5cqw] overflow-y-auto overscroll-contain rounded-[1.2cqw] border border-slate-300/40 bg-[#050a1e]/80 px-[2.2cqw] py-[1.8cqw] text-[max(10.5px,1.75cqw)] leading-[1.5] text-slate-100 shadow-[inset_0_0.4cqw_1.4cqw_rgba(0,0,0,0.65)] [scrollbar-color:#e9b949_transparent] [scrollbar-width:thin] focus:outline-none"
              >
                <p className="font-bold tracking-wide text-white">SOFTWARE DISCLAIMER</p>
                <p>Thank you for playing. This software is designed solely for the amusement and entertainment of the players.</p>
                <p>By continuing to play, you acknowledge and agree to the following:</p>
                <ol className="list-none">
                  <li>(1) You are 21 years of age or older;</li>
                  <li className="pl-[2.2em] -indent-[2.2em]">
                    (2) You agree that neither the Distributor nor the Manufacturer of the Software has any liability related to the Software, including the
                    redemption of any voucher related to game play;
                  </li>
                  <li className="pl-[2.2em] -indent-[2.2em]">
                    (3) You agree that neither the Distributor nor the Manufacturer will be liable to you for any loss or damage incurred by you, whether
                    direct, indirect, incidental, special, exemplary or consequential;
                  </li>
                  <li className="pl-[2.2em] -indent-[2.2em]">
                    (4) The Distributor, Manufacturer and Retail Operator make no representations or warranties, express or implied, regarding the Software
                    or game play. Please play responsibly.
                  </li>
                  <li className="pl-[2.2em] -indent-[2.2em] font-semibold text-[#fcd34d]">
                    (5) We have noticed pirated copies of &ldquo;Shamrock Spin&rdquo; that cause property losses to players. To protect your rights and the
                    security of your account, please play on the website:{" "}
                    <a href={site} className="break-all font-bold text-cyan-300 underline-offset-2 hover:underline">
                      {site}
                    </a>{" "}
                    ONLY!
                  </li>
                </ol>
              </div>

              {/* ---- the choice ---- */}
              {view ? (
                <div className="mt-[2cqw] flex items-center justify-center px-[4cqw]">
                  <button ref={closeButton} type="button" onClick={close} className={PILL}>
                    <span aria-hidden className="pointer-events-none absolute inset-x-[8%] top-[6%] h-[38%] rounded-full bg-gradient-to-b from-white/70 to-white/0" />
                    <span className="relative">Close</span>
                  </button>
                </div>
              ) : (
              <div className="mt-[2cqw] flex items-center justify-between gap-[4cqw] px-[4cqw]">
                <button type="button" onClick={props.onDecline} className={PILL}>
                  <span aria-hidden className="pointer-events-none absolute inset-x-[8%] top-[6%] h-[38%] rounded-full bg-gradient-to-b from-white/70 to-white/0" />
                  <span className="relative">No, thanks</span>
                </button>
                <button type="button" onClick={agree} className={PILL} autoFocus>
                  <span aria-hidden className="pointer-events-none absolute inset-x-[8%] top-[6%] h-[38%] rounded-full bg-gradient-to-b from-white/70 to-white/0" />
                  <span className="relative">I agree</span>
                </button>
              </div>
              )}
            </div>
          </div>
        </div>
      </div>
      </div>
      {/* read-only: the lobby's rules tab, now pointing right » — it sends the rules back */}
      {/* (in a box as wide as the lobby — max 1800px, centred — so it lands exactly on that tab) */}
      {view && (
        <div className="pointer-events-none absolute inset-0 mx-auto max-w-[1800px] [&>button]:pointer-events-auto">
          <RulesTab direction="close" onClick={close} />
        </div>
      )}
    </div>,
    document.body
  );
}
