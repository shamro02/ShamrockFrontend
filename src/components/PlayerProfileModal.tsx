import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, KeyRound, LogOut, X } from "lucide-react";
import { AuthUser, changeMyPasswordRequest } from "../api/authApi";
import { useAuth } from "../context/AuthContext";

/**
 * The player's profile popup (home page → tap your picture in the header). Same design as the
 * login popup (LoginModal): navy gradient panel, cyan glow border, gold serif title, ✕ / Esc /
 * tap outside to close.
 *
 * Shows the profile picture (or the name's first letter), username, full name, email, phone,
 * balance and the date the account was made — "Not added yet" for anything missing, and a Log out
 * button, and "Change password" — a player may change their own password ONCE (the username never);
 * after that their vendor changes it for them. Players get this popup; the Super Admin and Vendors go straight to their dashboard
 * instead (except the Super Admin in the Android app, which has no dashboard).
 *
 * Sizing: like the login popup, everything scales with the popup's own width (`cqw`), which follows
 * the screen and is capped by its height, so the proportions hold on a small phone in landscape,
 * in the Android app, on a tablet or a big monitor. `force-landscape-wrapper` rotates it along with
 * the lobby on touch browsers that turn the page while the phone is upright.
 */

const SERIF = "[font-family:Ultra,Georgia,serif]";

interface Props {
  user: AuthUser;
  onClose: () => void;
  onLogout: () => void;
}

function Avatar({ user }: { user: AuthUser }) {
  const [broken, setBroken] = useState(false);
  const letter = (user.fullName || user.username).trim().charAt(0).toUpperCase() || "?";
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-full border-[max(2px,0.45cqw)] border-cyan-300/80 bg-gradient-to-b from-[#1e3a8a] to-[#0a1230] shadow-[0_0_1.6cqw_rgba(34,211,238,0.55),inset_0_0.3cqw_0.8cqw_rgba(0,0,0,0.5)]">
      {user.avatarUrl && !broken ? (
        <img src={user.avatarUrl} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <span
          className={`${SERIF} flex h-full w-full items-center justify-center text-[9cqw] leading-none text-[#fcd34d] [text-shadow:0_0.4cqw_0_#5b2a06]`}
        >
          {letter}
        </span>
      )}
    </div>
  );
}

function Row({ label, children, empty }: { label: string; children: ReactNode; empty?: boolean }) {
  return (
    <>
      <dt className={`${SERIF} whitespace-nowrap text-right text-[max(11px,2.6cqw)] leading-tight text-sky-200 [text-shadow:0_0.25cqw_0_rgba(0,0,0,0.6)]`}>
        {label}
      </dt>
      <dd
        className={`min-w-0 break-words rounded-[1cqw] border border-sky-400/40 bg-gradient-to-b from-[#1e3a8a]/80 to-[#1a2f6e]/80 px-[1.6cqw] py-[0.7cqw] text-[max(12px,2.3cqw)] font-semibold leading-snug [overflow-wrap:anywhere] ${
          empty ? "italic text-sky-200/55" : "text-white"
        }`}
      >
        {children}
      </dd>
    </>
  );
}

const NOT_ADDED = "Not added yet";
const PASSWORD_MIN = 6;

function PasswordField({ label, value, onChange, autoComplete, autoFocus }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <label className="block">
      <span className={`${SERIF} mb-[0.6cqw] block text-[max(11px,2.4cqw)] leading-tight text-sky-200 [text-shadow:0_0.25cqw_0_rgba(0,0,0,0.6)]`}>{label}</span>
      <span className="relative block">
        <input
          type={shown ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          maxLength={128}
          className="w-full rounded-[1cqw] border border-sky-400/40 bg-gradient-to-b from-[#1e3a8a]/80 to-[#1a2f6e]/80 py-[0.9cqw] pl-[1.6cqw] pr-[6cqw] text-[max(13px,2.4cqw)] font-semibold text-white outline-none placeholder:text-sky-200/40 focus:border-cyan-300"
        />
        <button
          type="button"
          onClick={() => setShown((v) => !v)}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute right-[1.2cqw] top-1/2 -translate-y-1/2 text-sky-200/80 hover:text-white"
        >
          {shown ? <EyeOff className="h-[max(16px,2.8cqw)] w-[max(16px,2.8cqw)]" /> : <Eye className="h-[max(16px,2.8cqw)] w-[max(16px,2.8cqw)]" />}
        </button>
      </span>
    </label>
  );
}

/** The one-time "change my password" form (shown in place of the details). */
function ChangePasswordForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);
    if (!current) return setError("Type your current password.");
    if (next.length < PASSWORD_MIN) return setError(`The new password must be at least ${PASSWORD_MIN} characters.`);
    if (next !== confirm) return setError("The new passwords don't match.");
    if (next === current) return setError("Choose a password different from the current one.");
    setSaving(true);
    try {
      await changeMyPasswordRequest(current, next, confirm);
      onDone();
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Couldn't change the password. Please try again.");
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-[1.6cqw]">
      <p className="rounded-[1cqw] border border-amber-300/40 bg-amber-400/10 px-[1.6cqw] py-[1cqw] text-[max(11px,2.2cqw)] leading-snug text-amber-100">
        You can change your password <b>only once</b>. After that, ask your vendor to change it. Your username can't be changed.
      </p>
      <PasswordField label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" autoFocus />
      <PasswordField label={`New password (at least ${PASSWORD_MIN} characters)`} value={next} onChange={setNext} autoComplete="new-password" />
      <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
      {error && (
        <p role="alert" className="rounded-[1cqw] bg-rose-500/20 px-[1.6cqw] py-[0.9cqw] text-[max(11px,2.2cqw)] font-semibold text-rose-100">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-[2.4cqw] pt-[0.6cqw]">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className={`${SERIF} h-[max(34px,6cqw)] min-w-[max(110px,20cqw)] rounded-full border-[max(1.5px,0.3cqw)] border-sky-300/50 bg-[#13214d] px-[3cqw] text-[max(12px,2.5cqw)] leading-none text-sky-100 hover:bg-[#1d3170] disabled:opacity-50`}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className={`${SERIF} h-[max(34px,6cqw)] min-w-[max(130px,24cqw)] rounded-full border-[max(1.5px,0.3cqw)] border-emerald-200/70 bg-gradient-to-b from-[#34d399] via-[#059669] to-[#065f46] px-[3cqw] text-[max(12px,2.5cqw)] leading-none text-white shadow-[0_0.5cqw_0_#064e3b] [text-shadow:0_0.25cqw_0_#064e3b] hover:brightness-110 disabled:opacity-60`}
        >
          {saving ? "Saving…" : "Save password"}
        </button>
      </div>
    </form>
  );
}

export function PlayerProfileModal({ user, onClose, onLogout }: Props) {
  const frameRef = useRef<HTMLDivElement>(null);
  const { updateUser } = useAuth();
  const [changing, setChanging] = useState(false);
  const [changed, setChanged] = useState(false);
  const pressStartedOutside = useRef(false);

  // Esc closes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const outside = (target: EventTarget) => !frameRef.current?.contains(target as Node);

  const since = user.createdAt ? new Date(user.createdAt) : null;
  const sinceText =
    since && !Number.isNaN(since.getTime())
      ? since.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
      : null;

  const rows: { label: string; value: string | null }[] = [
    { label: "Username", value: user.username },
    { label: "Name", value: user.fullName?.trim() || null },
    { label: "Email", value: user.email?.trim() || null },
    { label: "Phone", value: user.phone?.trim() || null },
    { label: "Balance", value: `$${user.balance.toFixed(2)}` },
    { label: "Member since", value: sinceText },
  ];

  // Rendered at the end of <body> (like the login popup), not inside the lobby: the lobby box is
  // itself turned 90° on upright phones, and this popup turns itself — inside it, it'd turn twice.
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
        {/* sizing box: its width is the unit (cqw) for everything inside; a bit narrower per
            screen height than the login popup, since there are more rows */}
        <div className="w-[min(94cqw,max(300px,min(680px,calc((100cqh-24px)*1.42))))] [container-type:inline-size]">
          <div
            ref={frameRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-title"
            className="rounded-[3cqw] border-[max(2px,0.35cqw)] border-cyan-300/80 bg-gradient-to-b from-[#1d3170] via-[#13214d] to-[#0a1230] px-[1.4cqw] pb-[1.4cqw] shadow-[0_0_28px_rgba(34,211,238,0.45),inset_0_2px_0_rgba(255,255,255,0.18)]"
          >
            {/* ---- header: title + close ---- */}
            <div className="relative flex items-center justify-center pb-[1.4cqw] pt-[1.6cqw]">
              <h2
                id="profile-title"
                className={`${SERIF} bg-gradient-to-b from-[#fff6c7] via-[#fcd34d] to-[#d97706] bg-clip-text text-[5.6cqw] leading-none tracking-[0.04em] text-transparent [filter:drop-shadow(0_0.35cqw_0_#5b2a06)_drop-shadow(0_0_0.8cqw_rgba(250,204,21,0.45))]`}
              >
                PROFILE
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

            {/* ---- dark inner panel: picture + details (or the change-password form) ---- */}
            <div className="rounded-[2.4cqw] border border-sky-400/25 bg-[#050a1e] px-[3.4cqw] py-[3.4cqw] shadow-[inset_0_0.4cqw_1.4cqw_rgba(0,0,0,0.65)]">
              {changing ? (
                <ChangePasswordForm
                  onCancel={() => setChanging(false)}
                  onDone={() => {
                    setChanging(false);
                    setChanged(true);
                    updateUser({ canChangePassword: false });
                  }}
                />
              ) : (
              <>
              {changed && (
                <p role="status" className="mb-[2cqw] rounded-[1cqw] bg-emerald-500/20 px-[1.6cqw] py-[0.9cqw] text-center text-[max(11px,2.3cqw)] font-semibold text-emerald-100">
                  Your password was changed. Use the new one next time you log in.
                </p>
              )}
              <div className="flex items-center gap-[4cqw]">
                <div className="flex w-[21cqw] shrink-0 flex-col items-center gap-[1.4cqw]">
                  <Avatar user={user} />
                  <span
                    className={`${SERIF} max-w-full truncate text-[max(11px,2.5cqw)] leading-none text-[#fcd34d] [text-shadow:0_0.25cqw_0_#5b2a06]`}
                  >
                    {user.username}
                  </span>
                </div>

                <dl className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[2.4cqw] gap-y-[1.3cqw]">
                  {rows.map((r) => (
                    <Row key={r.label} label={r.label} empty={!r.value}>
                      {r.value ?? NOT_ADDED}
                    </Row>
                  ))}
                </dl>
              </div>
              {/* the one-time change is used up: from now on the vendor changes it */}
              {!user.canChangePassword && !changed && user.role === "user" && (
                <p className="mt-[2cqw] text-center text-[max(10px,2cqw)] italic text-sky-200/60">To change your password, please ask your vendor.</p>
              )}
              </>
              )}
            </div>

            {/* ---- buttons ---- */}
            <div className={`flex flex-wrap justify-center gap-[2.4cqw] pb-[0.6cqw] pt-[2.2cqw] ${changing ? "hidden" : ""}`}>
              {user.canChangePassword && (
                <button
                  type="button"
                  onClick={() => setChanging(true)}
                  className={`${SERIF} relative flex h-[max(36px,6.6cqw)] min-w-[max(150px,28cqw)] items-center justify-center gap-[1cqw] overflow-hidden rounded-full border-[max(1.5px,0.3cqw)] border-sky-200/70 bg-gradient-to-b from-[#38bdf8] via-[#0284c7] to-[#075985] px-[3cqw] text-[max(13px,2.7cqw)] leading-none text-white shadow-[0_0.5cqw_0_#0c4a6e,0_0.8cqw_1.6cqw_rgba(0,0,0,0.5)] transition [text-shadow:0_0.25cqw_0_#0c4a6e] hover:brightness-110 active:translate-y-[0.3cqw] active:shadow-[0_0.2cqw_0_#0c4a6e]`}
                >
                  <span className="pointer-events-none absolute inset-x-[6%] top-[6%] h-[42%] rounded-full bg-gradient-to-b from-white/50 to-white/5" />
                  <KeyRound className="relative h-[max(15px,2.8cqw)] w-[max(15px,2.8cqw)]" />
                  <span className="relative">Change password</span>
                </button>
              )}
              <button
                type="button"
                onClick={onLogout}
                className={`${SERIF} relative flex h-[max(36px,6.6cqw)] min-w-[max(130px,24cqw)] items-center justify-center gap-[1cqw] overflow-hidden rounded-full border-[max(1.5px,0.3cqw)] border-rose-200/70 bg-gradient-to-b from-[#fb7185] via-[#e11d48] to-[#9f1239] px-[3cqw] text-[max(13px,2.7cqw)] leading-none text-white shadow-[0_0.5cqw_0_#881337,0_0.8cqw_1.6cqw_rgba(0,0,0,0.5)] transition [text-shadow:0_0.25cqw_0_#881337] hover:brightness-110 active:translate-y-[0.3cqw] active:shadow-[0_0.2cqw_0_#881337]`}
              >
                <span className="pointer-events-none absolute inset-x-[6%] top-[6%] h-[42%] rounded-full bg-gradient-to-b from-white/50 to-white/5" />
                <LogOut className="relative h-[max(15px,2.8cqw)] w-[max(15px,2.8cqw)]" />
                <span className="relative">Log out</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
