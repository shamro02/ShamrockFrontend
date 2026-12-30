import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { adminApi } from "./adminApi";

const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#000",
};

/**
 * Super Admin → Overview (right of the title): the "Inspect lock" switch.
 * Active: the home page and every game block the right-click menu and the browser's developer-tools
 * / view-source / save-page shortcuts (components/InspectLock.tsx). Inactive: everything works
 * normally. Saved on the server, so it applies to every visitor.
 */
export function InspectLockSwitch() {
  const [active, setActive] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    adminApi
      .getSiteProtection()
      .then((s) => setActive(s.inspectLock))
      .catch(() => setError(true));
  }, []);

  const toggle = async () => {
    if (active === null || saving) return;
    const next = !active;
    const confirm = await Swal.fire({
      title: next ? "Lock inspection?" : "Unlock inspection?",
      text: next
        ? "On the home page and all games, right-click and the developer-tools shortcuts (F12, Ctrl+Shift+I, Ctrl+U…) will be blocked for every visitor."
        : "Right-click and the developer-tools shortcuts will work normally again on the home page and games.",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: next ? "Lock" : "Unlock",
      ...swalStyle,
    });
    if (!confirm.isConfirmed) return;

    setSaving(true);
    try {
      const saved = await adminApi.setInspectLock(next);
      setActive(saved.inspectLock);
      void Swal.fire({
        toast: true,
        position: "top-end",
        icon: "success",
        title: saved.inspectLock ? "Inspect lock is active" : "Inspect lock is off",
        showConfirmButton: false,
        timer: 2000,
      });
    } catch {
      void Swal.fire({ title: "Couldn't save", text: "Please try again.", icon: "error", ...swalStyle });
    } finally {
      setSaving(false);
    }
  };

  const on = active === true;
  const Icon = on ? LockKeyhole : LockKeyholeOpen;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm sm:gap-4 sm:px-4">
      <Icon size={22} className={`flex-shrink-0 ${on ? "text-emerald-600" : "text-slate-700"}`} />
      <div className="min-w-0 leading-tight">
        <div className="text-[13px] font-bold text-slate-900 sm:text-sm">Inspect lock</div>
        <div className={`mt-0.5 truncate text-[11px] sm:text-xs ${error ? "text-rose-600" : on ? "text-emerald-600" : "text-slate-500"}`}>
          {error ? "Couldn't load" : active === null ? "Loading…" : on ? "Active — inspection is locked" : "Inactive — not locked"}
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Inspect lock"
        onClick={toggle}
        disabled={active === null || saving}
        className={`relative ml-auto inline-flex h-7 w-[52px] flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-2 ${
          on ? "bg-emerald-500" : "bg-slate-300"
        }`}
      >
        <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition-transform ${on ? "translate-x-[26px]" : "translate-x-0.5"}`} />
      </button>
    </div>
  );
}
