import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, RefreshCw, X } from "lucide-react";
import axios from "axios";
import { useAuth } from "../context/AuthContext";
import { getCaptchaRequest, type AuthUser } from "../api/authApi";

/**
 * The login popup (opened through LoginModalContext — the site has no login page).
 *
 * Layout: header with the "LOGIN" title + close ✕, a dark inner panel with two rows (Account =
 * username or email, Password with a show/hide eye) and one Login button underneath — drawn in the
 * home page's colours (navy panels, cyan glow border, gold title, green action button).
 *
 * Sizing: everything inside scales with the popup's own width (CSS container units, `cqw`), and that
 * width follows the screen — capped by the screen height too — so it keeps the same proportions on
 * a small phone in landscape, inside the Android app, a tablet or a large monitor. When the on-screen
 * keyboard leaves too little room it stays at a readable minimum size and the overlay scrolls.
 *
 * `force-landscape-wrapper` (index.css): on touch browsers that CSS-rotate the lobby while the phone
 * is held upright, the popup rotates with it; everywhere else the class does nothing.
 */

const SERIF = "[font-family:Ultra,Georgia,serif]";

interface Props {
  onClose: () => void;
  onLoggedIn: (user: AuthUser) => void;
  /** a short note above the form, e.g. why the player has to log in again */
  notice?: string;
  /** show the code row from the start (a Vendor logging in again after inactivity). It also
   * appears by itself whenever the server asks for a code. */
  requireCaptcha?: boolean;
  /** no way to close it (no ✕, no Esc, no tap outside) — the re-login after inactivity */
  locked?: boolean;
}

export function LoginModal({ onClose, onLoggedIn, notice, requireCaptcha = false, locked = false }: Props) {
  const { login } = useAuth();
  const [identifier, setIdentifier] = useState("");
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
  const pressStartedOutside = useRef(false);

  // Esc closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !locked) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, locked]);

  // focus the first box with a mouse/keyboard only — on phones that would pop the keyboard over the popup
  const autoFocus = typeof window !== "undefined" && window.matchMedia("(pointer: fine)").matches;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const answer = needCaptcha && captcha ? { id: captcha.id, code: captchaCode.trim() } : undefined;
      onLoggedIn(await login(identifier.trim(), password, answer));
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

  return (
    <div
      className="force-landscape-wrapper fixed inset-0 z-[10050] overflow-y-auto bg-[#02040d]/75 backdrop-blur-[3px] [container-type:size]"
      // a tap on the dimmed background closes — only when it also started there (not a text
      // selection dragged out of an input)
      onPointerDown={(e) => {
        pressStartedOutside.current = outside(e.target);
      }}
      onClick={(e) => {
        if (!locked && pressStartedOutside.current && outside(e.target)) onClose();
      }}
    >
      <div className="flex min-h-full items-center justify-center p-3">
        {/* sizing box: its width is the unit (cqw) for everything inside */}
        <div className="w-[min(94cqw,max(300px,min(660px,calc((100cqh-24px)*1.75))))] [container-type:inline-size]">
          <div
            ref={frameRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="login-title"
            className="rounded-[3cqw] border-[max(2px,0.35cqw)] border-cyan-300/80 bg-gradient-to-b from-[#1d3170] via-[#13214d] to-[#0a1230] px-[1.4cqw] pb-[1.4cqw] shadow-[0_0_28px_rgba(34,211,238,0.45),inset_0_2px_0_rgba(255,255,255,0.18)]"
          >
            {/* ---- header: title + close ---- */}
            <div className="relative flex items-center justify-center pb-[1.6cqw] pt-[1.8cqw]">
              <h2
                id="login-title"
                className={`${SERIF} bg-gradient-to-b from-[#fff6c7] via-[#fcd34d] to-[#d97706] bg-clip-text text-[6.2cqw] leading-none tracking-[0.04em] text-transparent [filter:drop-shadow(0_0.35cqw_0_#5b2a06)_drop-shadow(0_0_0.8cqw_rgba(250,204,21,0.45))]`}
              >
                LOGIN
              </h2>
              {!locked && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="absolute right-[0.8cqw] top-1/2 flex h-[max(28px,6cqw)] w-[max(28px,6cqw)] -translate-y-1/2 items-center justify-center text-sky-200/85 transition-colors [filter:drop-shadow(0_0.25cqw_0_rgba(0,0,0,0.55))] hover:text-white"
              >
                <X strokeWidth={4.5} className="h-full w-full" />
              </button>
              )}
            </div>

            {notice && (
              <p role="status" className="mb-[1.6cqw] rounded-[1.6cqw] border border-amber-300/40 bg-amber-400/10 px-[3cqw] py-[1.4cqw] text-center text-[max(12px,2.2cqw)] font-semibold text-amber-200">
                {notice}
              </p>
            )}
            <form onSubmit={submit}>
              {/* ---- dark inner panel: the two rows ---- */}
              <div className="rounded-[2.4cqw] border border-sky-400/25 bg-[#050a1e] px-[4cqw] py-[6.5cqw] shadow-[inset_0_0.4cqw_1.4cqw_rgba(0,0,0,0.65)]">
                <div className="mx-auto grid w-fit grid-cols-[auto_44cqw] items-center gap-x-[5cqw] gap-y-[4.6cqw]">
                  <label
                    htmlFor="login-account"
                    className={`${SERIF} text-right text-[4.3cqw] leading-none text-sky-200 [text-shadow:0_0.25cqw_0_rgba(0,0,0,0.6)]`}
                  >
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
                    autoFocus={autoFocus}
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="Enter username or email"
                    className={INPUT}
                  />

                  <label
                    htmlFor="login-password"
                    className={`${SERIF} text-right text-[4.3cqw] leading-none text-sky-200 [text-shadow:0_0.25cqw_0_rgba(0,0,0,0.6)]`}
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                      className={`${INPUT} pr-[max(34px,7cqw)]`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute inset-y-0 right-0 flex w-[max(34px,7cqw)] items-center justify-center text-sky-200/80 hover:text-white"
                    >
                      {showPassword ? (
                        <EyeOff className="h-[max(16px,2.9cqw)] w-[max(16px,2.9cqw)]" />
                      ) : (
                        <Eye className="h-[max(16px,2.9cqw)] w-[max(16px,2.9cqw)]" />
                      )}
                    </button>
                  </div>

                  {needCaptcha && (
                    <>
                      <label
                        htmlFor="login-captcha"
                        className={`${SERIF} text-right text-[4.3cqw] leading-none text-sky-200 [text-shadow:0_0.25cqw_0_rgba(0,0,0,0.6)]`}
                      >
                        Code
                      </label>
                      {/* one row: the code box, the code picture, then ↻ for a new code */}
                      <div className="flex items-center gap-[1.2cqw]">
                        <input
                          id="login-captcha"
                          type="text"
                          autoComplete="off"
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck={false}
                          maxLength={8}
                          required
                          value={captchaCode}
                          onChange={(e) => setCaptchaCode(e.target.value.toUpperCase())}
                          placeholder="Type code"
                          aria-describedby="login-captcha-picture"
                          className={`${INPUT} min-w-0 flex-1 uppercase tracking-[0.15em]`}
                        />
                        <span
                          id="login-captcha-picture"
                          className="flex h-[max(34px,6.4cqw)] w-[max(96px,19cqw)] shrink-0 items-center justify-center overflow-hidden rounded-[1.1cqw] border border-sky-400/60 bg-[#f3efe2]"
                        >
                          {captcha ? (
                            <img
                              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(captcha.svg)}`}
                              alt="Code to type"
                              draggable={false}
                              className="h-full w-full select-none object-fill"
                            />
                          ) : (
                            <span className="text-[max(11px,1.8cqw)] font-semibold text-slate-600">{captchaLoading ? "…" : "No code"}</span>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={newCaptcha}
                          disabled={captchaLoading}
                          aria-label="New code"
                          title="New code"
                          className="flex h-[max(34px,6.4cqw)] w-[max(30px,5.6cqw)] shrink-0 items-center justify-center rounded-[1.1cqw] border border-sky-400/60 bg-[#0d1a40] text-sky-200 transition hover:text-white disabled:opacity-60"
                        >
                          <RefreshCw className={`h-[max(15px,2.7cqw)] w-[max(15px,2.7cqw)] ${captchaLoading ? "animate-spin" : ""}`} />
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {error && (
                  <p role="alert" className="mt-[3cqw] text-center text-[max(12px,2.1cqw)] font-semibold text-rose-300">
                    {error}
                  </p>
                )}
              </div>

              {/* ---- Login button ---- */}
              <div className="flex justify-center pb-[0.6cqw] pt-[2.4cqw]">
                <button
                  type="submit"
                  disabled={loading}
                  className={`${SERIF} relative h-[max(36px,7.2cqw)] w-[max(120px,25cqw)] overflow-hidden rounded-full border-[max(1.5px,0.3cqw)] border-green-200/70 bg-gradient-to-b from-[#4ade80] via-[#16a34a] to-[#166534] text-[max(14px,3.1cqw)] leading-none text-white shadow-[0_0.5cqw_0_#14532d,0_0.8cqw_1.6cqw_rgba(0,0,0,0.5)] transition [text-shadow:0_0.25cqw_0_#14532d] hover:brightness-110 active:translate-y-[0.3cqw] active:shadow-[0_0.2cqw_0_#14532d] disabled:cursor-wait disabled:opacity-70`}
                >
                  {/* glossy top highlight */}
                  <span className="pointer-events-none absolute inset-x-[6%] top-[6%] h-[42%] rounded-full bg-gradient-to-b from-white/50 to-white/5" />
                  <span className="relative">{loading ? "Login…" : "Login"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Account / Password boxes. Typed text never below 16px — smaller makes iPhones zoom in on focus. */
const INPUT = [
  "h-[max(34px,6.4cqw)] w-full rounded-[1.1cqw] border border-sky-400/60",
  "bg-gradient-to-b from-[#1e3a8a] to-[#1a2f6e] px-[2cqw]",
  "text-[max(16px,2.4cqw)] font-semibold text-white outline-none",
  "shadow-[inset_0_0.25cqw_0.6cqw_rgba(0,0,0,0.35)] transition",
  "focus:border-cyan-300 focus:shadow-[0_0_0_2px_rgba(103,232,249,0.35),inset_0_0.25cqw_0.6cqw_rgba(0,0,0,0.35)]",
  // placeholder: uppercase serif like the design, but a lighter face than the titles so it stays readable when small
  "placeholder:[font-family:Georgia,'Times_New_Roman',serif] placeholder:text-[max(10px,1.9cqw)] placeholder:font-bold placeholder:uppercase placeholder:tracking-wide placeholder:text-sky-200/80",
].join(" ");
