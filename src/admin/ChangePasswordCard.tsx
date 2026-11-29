import { FormEvent, useState } from "react";
import { CheckCircle2, Eye, EyeOff, KeyRound } from "lucide-react";
import { adminApi } from "./adminApi";

/**
 * Profile → Change password: the logged-in Super Admin's / Vendor's OWN password (the server only
 * ever changes the caller's account). New + Confirm, at least 8 characters, must match, and can't be
 * the current one. A Vendor's new password shows straight away in the Super Admin's Vendors table
 * (live — see AdminAddVendorPage). The person stays logged in; the new one applies to the next login.
 */

const MIN = 8;

function PasswordField({
  id,
  label,
  value,
  onChange,
  invalid,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-slate-600">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`w-full rounded-lg border bg-white px-3 py-2 pr-10 text-sm text-slate-800 outline-none focus:ring-2 ${
            invalid ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100" : "border-slate-300 focus:border-purple-400 focus:ring-purple-100"
          }`}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-600"
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  );
}

export function ChangePasswordCard() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const tooShort = password.length > 0 && password.length < MIN;
  const mismatch = confirm.length > 0 && password !== confirm;
  const canSave = password.length >= MIN && password === confirm && !saving;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    setDone(false);
    try {
      await adminApi.changeOwnPassword(password, confirm);
      setPassword("");
      setConfirm("");
      setDone(true);
    } catch (err) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "Couldn't update the password. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2 xl:col-span-1">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
        <KeyRound size={16} className="text-purple-600" />
        Change password
      </h2>
      <p className="mb-4 text-xs text-slate-500">At least {MIN} characters. You stay logged in — use the new password next time you log in.</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-1">
        <PasswordField
          id="new-password"
          label="New password"
          value={password}
          onChange={(v) => {
            setPassword(v);
            setDone(false);
            setError(null);
          }}
          invalid={tooShort}
        />
        <PasswordField
          id="confirm-password"
          label="Confirm password"
          value={confirm}
          onChange={(v) => {
            setConfirm(v);
            setDone(false);
            setError(null);
          }}
          invalid={mismatch}
        />
      </div>
      <div className="mt-2 min-h-[18px] text-xs">
        {tooShort && <p className="text-rose-600">Use at least {MIN} characters.</p>}
        {!tooShort && mismatch && <p className="text-rose-600">The passwords don't match.</p>}
        {error && <p className="text-rose-600">{error}</p>}
        {done && (
          <p className="flex items-center gap-1 font-medium text-emerald-600">
            <CheckCircle2 size={14} /> Password updated.
          </p>
        )}
      </div>
      <div className="mt-auto flex justify-end pt-3">
        <button
          type="submit"
          disabled={!canSave}
          className="flex items-center gap-1.5 rounded-lg bg-purple-600 px-5 py-2 text-sm font-medium text-white hover:bg-purple-500 disabled:opacity-50"
        >
          <KeyRound size={16} />
          {saving ? "Updating…" : "Update password"}
        </button>
      </div>
    </form>
  );
}
