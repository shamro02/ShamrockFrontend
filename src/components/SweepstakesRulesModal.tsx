import { useEffect } from "react";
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

export function SweepstakesRulesModal({ userId, onAgree, onDecline }: { userId: string; onAgree: () => void; onDecline: () => void }) {
  const site = officialSiteUrl();

  // the lobby behind doesn't scroll while the rules are up
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const agree = () => {
    rememberAgreed(userId);
    onAgree();
  };

  return createPortal(
    <div className="force-landscape-wrapper fixed inset-0 z-[10080] overflow-y-auto bg-[#02040d]/80 backdrop-blur-[3px] [container-type:size]">
      <div className="flex min-h-full items-center justify-center p-2 sm:p-3">
        <div className="w-[min(96cqw,max(300px,min(940px,calc((100cqh-24px)*1.9))))] [container-type:inline-size]">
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
                  <li>(1) You are 18 years of age or older;</li>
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
              <div className="mt-[2cqw] flex items-center justify-between gap-[4cqw] px-[4cqw]">
                <button type="button" onClick={onDecline} className={PILL}>
                  <span aria-hidden className="pointer-events-none absolute inset-x-[8%] top-[6%] h-[38%] rounded-full bg-gradient-to-b from-white/70 to-white/0" />
                  <span className="relative">No, thanks</span>
                </button>
                <button type="button" onClick={agree} className={PILL} autoFocus>
                  <span aria-hidden className="pointer-events-none absolute inset-x-[8%] top-[6%] h-[38%] rounded-full bg-gradient-to-b from-white/70 to-white/0" />
                  <span className="relative">I agree</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
