import { FormEvent, useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import axios from "axios";
import { CircleAlert, Eye, EyeOff, Info, RefreshCw } from "lucide-react";
import { getCaptchaRequest } from "../api/authApi";
import { vendorBase, type StaffPortal } from "../admin/vendorPath";
import { isStaffRole } from "../auth/roles";
import { GooeySpinner } from "../components/GooeySpinner";
import { useAuth } from "../context/AuthContext";
import { useLoginModal } from "../context/LoginModalContext";
import { IS_NATIVE } from "../platform";

/**
 * The staff logins — one form at three addresses (admin/vendorPath.ts), each for its own accounts:
 * /admin (the Super Admin), /distributors-hub (distributors, sub-distributors), /vendor (vendors).
 * The server refuses any other account on each, and staff on the players' form (home page,
 * components/LoginModal.tsx) — backEnd controllers/authController.ts, `portal`.
 *
 * Logged in, they go to their own dashboard (admin/vendorPath.ts), or back to the page they were on.
 * An ordinary page: no full screen, no turning to landscape, any screen size, scrolls if it must.
 */

/** "Remember me": only the username / email, never the password — apart from the players' form's one. */
const REMEMBER_KEY = "texas-slots-remember-staff";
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

// (16px text: anything smaller makes iPhones zoom in on the box)
const INPUT =
  "h-12 w-full rounded-lg border border-[#3b5f80] bg-[#0b1b2a] px-3.5 text-base text-white outline-none transition-colors placeholder:text-slate-400 hover:border-[#5580a6] focus:border-amber-400 focus:ring-2 focus:ring-amber-400/30";
const LABEL = "mb-1.5 block text-sm font-medium text-slate-200";

/** Each login page's title (the form is the same). */
const PORTAL_TITLE: Record<StaffPortal, string> = {
  admin: "Super Admin login",
  distributors: "Distributors Hub login",
  vendor: "Vendor login",
};

export function StaffLoginPage({ portal }: { portal: StaffPortal }) {
  const { user, loading: checking, loggingIn, login } = useAuth();
  const { staffLogin, onStaffLoggedIn } = useLoginModal();
  const [identifier, setIdentifier] = useState(rememberedAccount);
  const [remember, setRemember] = useState(() => rememberedAccount() !== "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // the code to type — only when the server asks (a vendor logged out for inactivity)
  const [needCaptcha, setNeedCaptcha] = useState(false);
  const [captcha, setCaptcha] = useState<{ id: string; svg: string } | null>(null);
  const [captchaCode, setCaptchaCode] = useState("");
  const [captchaLoading, setCaptchaLoading] = useState(false);

  useEffect(() => {
    const before = document.title;
    document.title = `${PORTAL_TITLE[portal]} – Shamrock Spin`;
    return () => {
      document.title = before;
    };
  }, [portal]);

  const newCaptcha = useCallback(() => {
    setNeedCaptcha(true);
    setCaptchaLoading(true);
    setCaptchaCode("");
    getCaptchaRequest()
      .then(setCaptcha)
      .catch(() => setCaptcha(null))
      .finally(() => setCaptchaLoading(false));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setError(null);
    setSending(true);
    (document.activeElement as HTMLElement | null)?.blur(); // puts a phone's keyboard away
    try {
      const answer = needCaptcha && captcha ? { id: captcha.id, code: captchaCode.trim() } : undefined;
      const loggedIn = await login(identifier.trim(), password, portal, answer);
      saveRememberedAccount(remember ? identifier.trim() : null);
      onStaffLoggedIn(loggedIn);
    } catch (err) {
      const response = axios.isAxiosError(err) ? err.response : undefined;
      const data = response?.data as { error?: string; code?: string } | undefined;
      setError(
        response?.status === 401 && !data?.code
          ? "Wrong username or password."
          : data?.error ?? "Can't reach the server. Check your connection and try again."
      );
      setSending(false);
      // each code works once: any failed try needs a new one
      if (needCaptcha || data?.code === "CAPTCHA_REQUIRED" || data?.code === "CAPTCHA_WRONG") newCaptcha();
    }
  };

  // the Android app is for players
  if (IS_NATIVE) return <Navigate to="/" replace />;
  // already signed in as staff (not by the form just now — that one finishes by itself, above)
  if (user && isStaffRole(user.role) && !loggingIn && !sending) return <Navigate to={vendorBase(user)} replace />;

  // a mouse / keyboard only: on phones it would pop the keyboard up over the page
  const autoFocus = window.matchMedia("(pointer: fine)").matches;

  return (
    <main className="relative flex min-h-[100dvh] flex-col items-center justify-center bg-[#0d1f30] bg-[radial-gradient(ellipse_at_50%_30%,#163049_0%,#11263b_45%,#0a1824_100%)] px-4 py-6 font-ui text-slate-100 sm:py-10">
      {(sending || checking) && (
        <div className="login-spinner fixed inset-0 z-10 flex items-center justify-center">
          <GooeySpinner label={sending ? "Logging in" : "Loading"} />
        </div>
      )}

      <div className={`login-form ${sending || checking ? "login-form-away" : ""} w-full max-w-[420px]`}>
        <img
          src="/logo/logo2.webp"
          alt="Shamrock Spin"
          draggable={false}
          className="mx-auto mb-5 h-24 w-auto select-none object-contain sm:mb-7 sm:h-32 [@media(max-height:480px)]:mb-3 [@media(max-height:480px)]:h-16"
        />

        <div className="rounded-2xl border border-[#2d4d6b] bg-[#163049] p-5 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.6)] sm:p-8">
          <h1 className="text-2xl font-bold text-white">{PORTAL_TITLE[portal]}</h1>
          <p className="mt-1 text-sm text-slate-300">Log in to manage your account.</p>

          {staffLogin.notice && (
            <p role="status" className="mt-4 flex gap-2 rounded-lg border border-amber-300/30 bg-amber-400/10 px-3 py-2.5 text-sm text-amber-100">
              <Info size={18} className="mt-px shrink-0 text-amber-300" aria-hidden />
              {staffLogin.notice}
            </p>
          )}

          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="staff-account" className={LABEL}>
                Username or email
              </label>
              <input
                id="staff-account"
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
                className={INPUT}
              />
            </div>

            <div>
              <label htmlFor="staff-password" className={LABEL}>
                Password
              </label>
              <div className="relative">
                <input
                  id="staff-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  autoFocus={autoFocus && !!identifier}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${INPUT} pr-12`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-lg text-slate-300 outline-none hover:text-white focus-visible:text-amber-300"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            {needCaptcha && (
              <div>
                <label htmlFor="staff-captcha" className={LABEL}>
                  Type the code in the picture
                </label>
                <div className="flex gap-2">
                  <input
                    id="staff-captcha"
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
                    aria-describedby="staff-captcha-hint"
                    className={`${INPUT} min-w-0 flex-1 tracking-[0.15em]`}
                  />
                  <span className="flex h-12 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#1e3a8a]">
                    {captcha ? (
                      <img
                        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(captcha.svg)}`}
                        alt="Code to type"
                        draggable={false}
                        className="h-full w-full select-none object-fill"
                      />
                    ) : (
                      <span className="text-sm text-white">{captchaLoading ? "…" : "No code"}</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={newCaptcha}
                    disabled={captchaLoading}
                    aria-label="New code"
                    title="New code"
                    className="flex h-12 w-11 shrink-0 items-center justify-center rounded-lg border border-[#3b5f80] text-slate-200 hover:text-white disabled:opacity-60"
                  >
                    <RefreshCw size={18} className={captchaLoading ? "animate-spin" : ""} />
                  </button>
                </div>
                <p id="staff-captcha-hint" className="mt-1.5 text-xs text-slate-300">
                  Small or capital letters — both work.
                </p>
              </div>
            )}

            <label className="flex w-fit cursor-pointer select-none items-center gap-2.5 py-1 text-sm text-slate-200">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="h-[18px] w-[18px] cursor-pointer accent-amber-400"
              />
              Remember me
            </label>

            {error && (
              <p role="alert" className="flex gap-2 rounded-lg border border-rose-400/40 bg-rose-500/10 px-3 py-2.5 text-sm text-rose-100">
                <CircleAlert size={18} className="mt-px shrink-0 text-rose-300" aria-hidden />
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={sending}
              className="h-12 w-full rounded-lg bg-gradient-to-b from-amber-400 to-amber-500 text-base font-bold text-slate-950 outline-none transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-white active:translate-y-px"
            >
              Log in
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
