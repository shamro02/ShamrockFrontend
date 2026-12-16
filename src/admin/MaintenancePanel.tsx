import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import { Wrench } from "lucide-react";
import { adminApi } from "./adminApi";
import { DEFAULT_MAINTENANCE_MESSAGE } from "../components/MaintenanceGate";

const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#000",
};

const MESSAGE_MAX = 300;

/**
 * Super Admin → Overview: the "Maintenance mode" section. On: every player sees the maintenance page
 * (components/MaintenanceGate.tsx) and can't log in or play, until it's switched off. The Super
 * Admin and Vendors keep full access. The message is optional (empty = the default text).
 */
export function MaintenancePanel() {
  const [on, setOn] = useState<boolean | null>(null);
  const [message, setMessage] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    adminApi
      .getSiteProtection()
      .then((s) => {
        setOn(s.maintenance);
        setMessage(s.maintenanceMessage);
        setSavedMessage(s.maintenanceMessage);
      })
      .catch(() => setError(true));
  }, []);

  const toast = (title: string) =>
    void Swal.fire({ toast: true, position: "top-end", icon: "success", title, showConfirmButton: false, timer: 2000 });

  const save = async (change: { maintenance?: boolean; maintenanceMessage?: string }, done: string) => {
    setSaving(true);
    try {
      const saved = await adminApi.setMaintenance(change);
      setOn(saved.maintenance);
      setMessage(saved.maintenanceMessage);
      setSavedMessage(saved.maintenanceMessage);
      toast(done);
    } catch {
      void Swal.fire({ title: "Couldn't save", text: "Please try again.", icon: "error", ...swalStyle });
    } finally {
      setSaving(false);
    }
  };

  const toggle = async () => {
    if (on === null || saving) return;
    const next = !on;
    const confirm = await Swal.fire({
      title: next ? "Turn on maintenance?" : "Turn off maintenance?",
      text: next
        ? "Every player will see the maintenance page and won't be able to log in or play until you turn it off. You and your vendors keep full access."
        : "Players will be able to log in and play again.",
      icon: next ? "warning" : "question",
      showCancelButton: true,
      confirmButtonText: next ? "Turn on" : "Turn off",
      ...swalStyle,
    });
    if (!confirm.isConfirmed) return;
    // a message typed but not saved yet goes with it
    await save(
      { maintenance: next, ...(message !== savedMessage ? { maintenanceMessage: message } : {}) },
      next ? "Maintenance mode is on" : "Maintenance mode is off"
    );
  };

  const active = on === true;
  const messageChanged = message.trim() !== savedMessage.trim();

  return (
    <section
      className={`h-full rounded-2xl border bg-white p-5 shadow-sm ${active ? "border-amber-300 ring-2 ring-amber-200" : "border-slate-200"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${active ? "bg-amber-100 text-amber-600" : "bg-slate-100 text-slate-500"}`}>
            <Wrench size={20} />
          </span>
          <div className="leading-tight">
            <h2 className="text-base font-semibold text-slate-800">Maintenance mode</h2>
            <p className={`text-xs ${error ? "text-rose-600" : active ? "font-medium text-amber-600" : "text-slate-500"}`}>
              {error
                ? "Couldn't load"
                : on === null
                  ? "Loading…"
                  : active
                    ? "ON — players see the maintenance page and can't play"
                    : "Off — the site is open to players"}
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-label="Maintenance mode"
          onClick={toggle}
          disabled={on === null || saving}
          className={`relative inline-flex h-7 w-14 flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
            active ? "bg-amber-500" : "bg-slate-300"
          }`}
        >
          <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition-transform ${active ? "translate-x-[30px]" : "translate-x-0.5"}`} />
        </button>
      </div>

      <label className="mt-4 block text-xs font-medium text-slate-600" htmlFor="maintenance-message">
        Message players will see (optional)
      </label>
      <textarea
        id="maintenance-message"
        value={message}
        maxLength={MESSAGE_MAX}
        onChange={(e) => setMessage(e.target.value)}
        placeholder={DEFAULT_MAINTENANCE_MESSAGE}
        rows={2}
        disabled={on === null}
        className="mt-1 w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-200"
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="text-xs text-slate-400">
          {message.length}/{MESSAGE_MAX}
        </span>
        <button
          type="button"
          onClick={() => void save({ maintenanceMessage: message }, "Message saved")}
          disabled={!messageChanged || saving || on === null}
          className="rounded-lg bg-slate-800 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Save message
        </button>
      </div>
    </section>
  );
}
