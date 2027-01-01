import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, RefreshCw, X } from "lucide-react";
import axios from "axios";
import { useAuth } from "../context/AuthContext";
import { getCaptchaRequest, type AuthUser, type LoginPortal } from "../api/authApi";
import { GooeySpinner } from "./GooeySpinner";
import { ElectricOutline } from "./ElectricOutline";
// (switched off) the rectangle electric border — was around the login box, then the logo:
// import ElectricBorder from "./ElectricBorder";
// /** a mouse (not touch): the electric border reacts to it — on a phone the page may be turned 90°,
//  * where its pointer maths would put the sparks in the wrong place */
// const FINE_POINTER = typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

/**
 * The login panel: a wide, low box — on the left the rows (Account = username or email, Password with
 * a show/hide eye), on the right "Remember me" and the OK button — in the site's colours (navy panel,
 * cyan glow border, green button). Used in two places:
 *   - `screen`: on the home page (Home2Page) — drawn straight on the home background in place of the
 *     header, cards and footer, with the logo above it and no dimming; ✕ / Esc goes back to them;
 *   - as a popup over any other page (LoginModalContext), e.g. a Vendor logging in again.
 *
 * OK pressed: the logo and panel make way for the spinner (GooeySpinner) for 3 seconds (AuthContext
 * SPINNER_MS), then the player is in. A refused login brings the panel back at once, with the reason.
 *
 * Sizing: everything inside scales with the panel's own width (CSS container units, `cqw`), and that
 * width follows the screen — its height too — so it keeps the same proportions on a small phone in
 * landscape, inside the Android app, a tablet or a large monitor. When the on-screen keyboard leaves
 * too little room it stays at a readable minimum size and scrolls (the logo steps aside). On a very
 * narrow (upright) screen the right side goes under the rows.
 *
 * `force-landscape-wrapper` (index.css): on touch browsers that CSS-rotate the lobby while the phone
 * is held upright, the popup rotates with it. The home page's own panel is already inside the page's
 * rotated box, so it doesn't use the class.
 */

const SERIF = "[font-family:Ultra,Georgia,serif]";

/** "Remember me": only the username / email is kept on this device — never the password. */
const REMEMBER_KEY = "texas-slots-remember-account";
function rememberedAccount(): string {
  try {
    return localStorage.getItem(REMEMBER_KEY) ?? "";
  } catch {
    return "";
  }
}
function saveRememberedAccount(account: string | null) {
  try {
    if (account) localStorage.setItem(REMEMBER_KEY, account);
    else localStorage.removeItem(REMEMBER_KEY);
  } catch {
    /* private mode — just not remembered */
  }
}

interface Props {
  onClose: () => void;
  onLoggedIn: (user: AuthUser) => void;
  /** whose login this is — players' unless it's a Vendor logging in again (staff log in on /admin, /distributors-hub, /vendor) */
  portal?: LoginPortal;
  /** a short note above the form, e.g. why the player has to log in again */
  notice?: string;
  /** show the code row from the start (a Vendor logging in again after inactivity). It also
   * appears by itself whenever the server asks for a code. */
  requireCaptcha?: boolean;
  /** no way to close it (no ✕, no Esc, no tap outside) — the re-login after inactivity */
  locked?: boolean;
  /** the home page's login screen: no dimming, the logo above */
  screen?: boolean;
  /** screen only: logged in — fading out while the lobby comes in */
  leaving?: boolean;
  /** screen only: drawn once, unseen, ahead of time — the first drawing of its glows and shadows takes
   * a slow graphics chip a moment, which would make its first opening stutter */
  warmUp?: boolean;
  /** shown under the notice, e.g. to check the connection again */
  onRetry?: () => void;
}

export function LoginModal({ onClose, onLoggedIn, portal = "player", notice, requireCaptcha = false, locked = false, screen = false, leaving = false, warmUp = false, onRetry }: Props) {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState(rememberedAccount);
  const [remember, setRemember] = useState(() => rememberedAccount() !== "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // the code to type: its id + picture (from the server), and what's typed
  const [needCaptcha, setNeedCaptcha] = useState(requireCaptcha);
  const [captcha, setCaptcha] = useState<{ id: string; svg: string } | null>(null);
  const [captchaCode, setCaptchaCode] = useState("");
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const newCaptcha = useCallback(() => {
    setCaptchaLoading(true);
    setCaptchaCode("");
    getCaptchaRequest()
      .then(setCaptcha)
      .catch(() => setCaptcha(null))
      .finally(() => setCaptchaLoading(false));
  }, []);
  useEffect(() => {
    if (needCaptcha) newCaptcha();
  }, [needCaptcha, newCaptcha]);

  const frameRef = useRef<HTMLDivElement>(null);
  // the electric line: home login screen only (around the logo's own outline)
  const electric = screen && !warmUp;
  // (switched off) the electric border around the login box needed the box's width for its corners
  // const panelRef = useRef<HTMLDivElement>(null);
  // const [panelWidth, setPanelWidth] = useState(0);
  // useEffect(() => {
  //   const el = panelRef.current;
  //   if (!electric || !el) return;
  //   const measure = () => setPanelWidth(el.offsetWidth);
  //   measure();
  //   const observer = new ResizeObserver(measure);
  //   observer.observe(el);
  //   return () => observer.disconnect();
  // }, [electric]);
  const pressStartedOutside = useRef(false);

  // Esc closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked && !warmUp && !loading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, locked, warmUp, loading]);

  // focus the first box with a mouse/keyboard only — on phones that would pop the keyboard over the popup
  const autoFocus = !warmUp && typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    // puts a phone's on-screen keyboard away, so the spinner has the whole screen
    (document.activeElement as HTMLElement | null)?.blur();
    try {
      const answer = needCaptcha && captcha ? { id: captcha.id, code: captchaCode.trim() } : undefined;
      const loggedIn = await login(identifier.trim(), password, portal, answer);
      saveRememberedAccount(remember ? identifier.trim() : null);
      onLoggedIn(loggedIn);
    } catch (err: any) {
      setError(err?.response?.data?.error ?? "Something went wrong");
      setLoading(false);
      // the server wants a code (or the one typed was wrong): show the row with a new code — each
      // code works once, so any failed try needs a fresh one
      const code = axios.isAxiosError(err) ? (err.response?.data as { code?: string } | undefined)?.code : undefined;
      if (code === "CAPTCHA_REQUIRED" || code === "CAPTCHA_WRONG") {
        if (!needCaptcha) setNeedCaptcha(true);
        else newCaptcha();
      } else if (needCaptcha) newCaptcha();
    }
  };

  const outside = (target: EventTarget) => !frameRef.current?.contains(target as Node);

  const labelClass = `${SERIF} whitespace-nowrap text-right text-[max(13px,2.7cqw)] uppercase leading-none tracking-[0.04em] text-sky-200 [text-shadow:0_0.25cqw_0_rgba(0,0,0,0.6)]`;

  const frame = (
      <div
        ref={frameRef}
        role={screen ? "region" : "dialog"}
        aria-modal={screen ? undefined : true}
        aria-label="Log in"
        className="relative rounded-[2.2cqw] border-[max(2px,0.35cqw)] border-cyan-300/80 bg-gradient-to-b from-[#1d3170]/35 via-[#13214d]/35 to-[#0a1230]/35 p-[max(6px,0.9cqw)] shadow-[0_0_28px_rgba(34,211,238,0.45),inset_0_2px_0_rgba(255,255,255,0.18)]"
      >
        {!locked && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute -right-2.5 -top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 border-cyan-300/80 bg-[#13214d] text-sky-200 transition-colors hover:text-white"
          >
            <X strokeWidth={4} className="h-4 w-4" />
          </button>
        )}

        <form
          onSubmit={submit}
          className="rounded-[1.6cqw] border border-sky-400/25 bg-[#050a1e]/45 px-[max(12px,3cqw)] pb-[max(6px,1.2cqw)] pt-[max(12px,2.8cqw)] shadow-[inset_0_0.4cqw_1.4cqw_rgba(0,0,0,0.65)]"
        >
          {notice && (
            <p role="status" className="mb-[max(8px,1.8cqw)] rounded-[1cqw] border border-amber-300/40 bg-amber-400/10 px-[2cqw] py-[max(4px,0.8cqw)] text-center text-[max(12px,1.7cqw)] font-semibold text-amber-200">
              {notice}
              {onRetry && (
                <button type="button" onClick={onRetry} className="ml-2 underline underline-offset-2 hover:text-white">
                  Try again
                </button>
              )}
            </p>
          )}

          {/* left: the rows · right: Remember me (first row) and OK (under it) */}
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[max(10px,2.2cqw)] gap-y-[max(8px,2cqw)] [@container_(min-width:480px)]:grid-cols-[auto_minmax(0,1fr)_27cqw]">
            <label htmlFor="login-account" className={labelClass}>
              Account
            </label>
            <input
              id="login-account"
              type="text"
              inputMode="email"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus={autoFocus && !identifier}
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Username or email"
              className={INPUT}
            />

            <label htmlFor="login-password" className={labelClass}>
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                // the account is already filled in (Remember me): start at the password
                autoFocus={autoFocus && !!identifier}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className={`${INPUT} pr-[max(34px,5cqw)]`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-[max(34px,5cqw)] items-center justify-center text-sky-200/80 hover:text-white"
              >
                {showPassword ? (
                  <EyeOff className="h-[max(16px,2.2cqw)] w-[max(16px,2.2cqw)]" />
                ) : (
                  <Eye className="h-[max(16px,2.2cqw)] w-[max(16px,2.2cqw)]" />
                )}
              </button>
            </div>

            {needCaptcha && (
              <>
                <label htmlFor="login-captcha" className={labelClass}>
                  Code
                </label>
                {/* one row: the code box, the code picture, then ↻ for a new code */}
                <div className="flex items-center gap-[1.2cqw]">
                  <input
                    id="login-captcha"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    maxLength={12}
                    required
                    value={captchaCode}
                    // typed as it is: the server ignores capital / small letters (a shown "A" may be typed "a")
                    onChange={(e) => setCaptchaCode(e.target.value)}
                    placeholder="Type code"
                    title="Small or capital letters — both work"
                    aria-describedby="login-captcha-picture"
                    className={`${INPUT} min-w-0 flex-1 tracking-[0.15em]`}
                  />
                  <span
                    id="login-captcha-picture"
                    className="flex h-[max(34px,4.6cqw)] w-[max(96px,14cqw)] shrink-0 items-center justify-center overflow-hidden rounded-[1.1cqw] border border-sky-400/60 bg-[#1e3a8a]"
                  >
                    {captcha ? (
                      <img
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(captcha.svg)}`}
                        alt="Code to type"
                        draggable={false}
                        className="h-full w-full select-none object-fill"
                      />
                    ) : (
                      <span className="text-[max(11px,1.8cqw)] font-semibold text-white">{captchaLoading ? "…" : "No code"}</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={newCaptcha}
                    disabled={captchaLoading}
                    aria-label="New code"
                    title="New code"
                    className="flex h-[max(34px,4.6cqw)] w-[max(30px,5.6cqw)] shrink-0 items-center justify-center rounded-[1.1cqw] border border-sky-400/60 bg-[#0d1a40] text-sky-200 transition hover:text-white disabled:opacity-60"
                  >
                    <RefreshCw className={`h-[max(15px,2.7cqw)] w-[max(15px,2.7cqw)] ${captchaLoading ? "animate-spin" : ""}`} />
                  </button>
                </div>
              </>
            )}

            <label className="col-span-2 flex cursor-pointer select-none items-center justify-center gap-[max(7px,1cqw)] text-[max(13px,2cqw)] font-semibold text-slate-100 [@container_(min-width:480px)]:col-span-1 [@container_(min-width:480px)]:col-start-3 [@container_(min-width:480px)]:row-start-1">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-[max(16px,2cqw)] w-[max(16px,2cqw)] cursor-pointer accent-[#16a34a]"
              />
              Remember me
            </label>

            <button
              type="submit"
              disabled={loading}
              aria-label="Log in"
              className={`${SERIF} relative col-span-2 h-[max(38px,5.6cqw)] w-full overflow-hidden rounded-full border-[max(1.5px,0.25cqw)] border-green-200/70 bg-gradient-to-b from-[#4ade80] via-[#16a34a] to-[#166534] text-[max(17px,3cqw)] leading-none text-white shadow-[0_0.5cqw_0_#14532d,0_0.8cqw_1.6cqw_rgba(0,0,0,0.5)] transition [text-shadow:0_0.25cqw_0_#14532d] hover:brightness-110 active:translate-y-[0.3cqw] active:shadow-[0_0.2cqw_0_#14532d] disabled:cursor-wait [@container_(min-width:480px)]:col-span-1 [@container_(min-width:480px)]:col-start-3 [@container_(min-width:480px)]:row-start-2 ${
                needCaptcha ? "[@container_(min-width:480px)]:row-span-2" : ""
              }`}
            >
              {/* glossy top highlight */}
              <span className="pointer-events-none absolute inset-x-[4%] top-[6%] h-[42%] rounded-full bg-gradient-to-b from-white/50 to-white/5" />
              <span className="relative inline-flex items-center justify-center">
                OK
              </span>
            </button>
          </div>

          {/* its line is always there, so an error never makes the panel jump */}
          <p role="alert" className="mt-[max(4px,0.9cqw)] min-h-[1.5em] text-center text-[max(12px,1.7cqw)] font-semibold leading-[1.5] text-rose-300 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
            {error}
          </p>
        </form>
      </div>
  );
  const panel = (
    // sizing box: its width is the unit (cqw) for everything inside
    <div className="login-panel w-[min(94cqw,1000px,max(560px,min(72cqw,150cqh)))] shrink-0 [container-type:inline-size]">
      {/* (switched off — the electric line is around the logo now) the moving electric line around
          the box, home login screen only; to bring it back, uncomment this, the ElectricBorder import and panelRef/panelWidth above:
      {electric ? (
        <ElectricBorder color="#7df9ff" speed={1} chaos={0.5} spread={0.6} strands={3} thickness={1.5} borderRadius={panelWidth * 0.022} interactive={FINE_POINTER}>
          {frame}
        </ElectricBorder>
      ) : (
        frame
      )} */}
      {frame}
    </div>
  );

  /** stays while the login screen fades out, too: the form doesn't show again after a login */
  const spinner = loading && (
    <div className="login-spinner pointer-events-none absolute inset-0 flex items-center justify-center">
      <GooeySpinner label="Logging in" />
    </div>
  );
  const formClass = `login-form ${loading ? "login-form-away" : ""}`;

  if (screen) {
    return (
      <div
        className={`login-screen ${warmUp ? "login-screen-warm" : leaving ? "login-screen-leave" : "login-screen-enter"} absolute inset-0 z-30 overflow-y-auto [container-type:size]`}
        aria-hidden={leaving || warmUp || undefined}
      >
        {spinner}
        {/* overflow-hidden: the electric border's glow reaches past the box — no scrollbars for it */}
        <div className={`${formClass} flex min-h-full flex-col items-center justify-center gap-[3.5cqh] overflow-hidden p-3 pb-[max(12px,4cqh)]`}>
          {/* the logo, with a moving electric line along its own curved outline (normal speed) */}
          <ElectricOutline
            src="/logo/logo2.webp"
            alt="Shamrock Spin"
            color="#7df9ff"
            speed={1}
            active={electric}
            className="login-logo shrink-0 [@container_(max-height:230px)]:hidden"
            imgClassName="block h-[min(38cqh,300px)] w-auto select-none object-contain drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]"
          />
          {panel}
        </div>
      </div>
    );
  }

  return (
    <div
      className="force-landscape-wrapper fixed inset-0 z-[10050] overflow-y-auto bg-[#02040d]/75 backdrop-blur-[3px] [container-type:size]"
      // a tap on the dimmed background closes — only when it also started there (not a text
      // selection dragged out of an input)
      onPointerDown={(e) => {
        pressStartedOutside.current = outside(e.target);
      }}
      onClick={(e) => {
        if (!locked && !loading && pressStartedOutside.current && outside(e.target)) onClose();
      }}
    >
      {spinner}
      <div className={`${formClass} flex min-h-full items-center justify-center p-4`}>{panel}</div>
    </div>
  );
}

/** Account / Password boxes. Typed text never below 16px — smaller makes iPhones zoom in on focus. */
const INPUT = [
  "h-[max(34px,4.6cqw)] w-full rounded-[0.8cqw] border border-sky-400/60",
  "bg-gradient-to-b from-[#1e3a8a] to-[#1a2f6e] px-[max(8px,1.5cqw)]",
  "text-[max(16px,2cqw)] font-semibold text-white outline-none",
  "shadow-[inset_0_0.25cqw_0.6cqw_rgba(0,0,0,0.35)] transition",
  "focus:border-cyan-300 focus:shadow-[0_0_0_2px_rgba(103,232,249,0.35),inset_0_0.25cqw_0.6cqw_rgba(0,0,0,0.35)]",
  // placeholder: uppercase serif like the design, but a lighter face than the titles so it stays readable when small
  "placeholder:[font-family:Georgia,'Times_New_Roman',serif] placeholder:text-[max(10px,1.4cqw)] placeholder:font-bold placeholder:uppercase placeholder:tracking-wide placeholder:text-sky-200/80",
].join(" ");
