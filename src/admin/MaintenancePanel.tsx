import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Swal from "sweetalert2";
import { Wrench, X, TriangleAlert } from "lucide-react";
import { adminApi } from "./adminApi";
import { DEFAULT_MAINTENANCE_MESSAGE } from "../components/MaintenanceGate";

const swalStyle = {
  background: "#ffffff",
  color: "#1e293b",
  confirmButtonColor: "#6366f1",
  cancelButtonColor: "#000",
};

const MESSAGE_MAX = 300;
/** The message players see is required to turn maintenance on: at least this many letters. */
const MESSAGE_MIN = 5;

const toast = (title: string) =>
  void Swal.fire({ toast: true, position: "top-end", icon: "success", title, showConfirmButton: false, timer: 2000 });

/**
 * Super Admin → Overview: the "Maintenance mode" card (beside "Inspect lock"). On: every player sees
 * the maintenance page (components/MaintenanceGate.tsx) and can't log in or play, until it's switched
 * off. The Super Admin and Vendors keep full access.
 *
 * Turning it ON never happens from the switch alone: the switch opens a popup where the message
 * players will see must be written (required), and maintenance starts only when "Send message" is
 * pressed. Cancel / ✕ / Esc / a click outside change nothing. While on, "Edit message" opens the same
 * popup to change the text; turning it off asks for a confirmation.
 */
export function MaintenancePanel({ onStatusChange }: { onStatusChange?: (on: boolean) => void } = {}) {
  const [on, setOn] = useState<boolean | null>(null);
  const [savedMessage, setSavedMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  /** the popup: "on" = turn maintenance on, "edit" = change the message while it's on */
  const [popup, setPopup] = useState<"on" | "edit" | null>(null);

  useEffect(() => {
    adminApi
      .getSiteProtection()
      .then((s) => {
        setOn(s.maintenance);
        setSavedMessage(s.maintenanceMessage);
      })
      .catch(() => setError(true));
  }, []);

  // tells the Overview (its "Platform open" pill) whenever the switch is loaded / changed
  useEffect(() => {
    if (on !== null) onStatusChange?.(on);
  }, [on, onStatusChange]);

  const turnOff = async () => {
    const confirm = await Swal.fire({
      title: "Turn off maintenance?",
      text: "Players will be able to log in and play again.",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Turn off",
      ...swalStyle,
    });
    if (!confirm.isConfirmed) return;
    setSaving(true);
    try {
      const saved = await adminApi.setMaintenance({ maintenance: false });
      setOn(saved.maintenance);
      setSavedMessage(saved.maintenanceMessage);
      toast("Maintenance mode is off");
    } catch {
      void Swal.fire({ title: "Couldn't save", text: "Please try again.", icon: "error", ...swalStyle });
    } finally {
      setSaving(false);
    }
  };

  const toggle = () => {
    if (on === null || saving) return;
    if (on) void turnOff();
    // ON only through the popup (the switch itself stays off until "Send message")
    else setPopup("on");
  };

  /** The popup's "Send message": turns maintenance on with the message (or just updates the message). */
  const send = async (message: string) => {
    const saved = await adminApi.setMaintenance(popup === "on" ? { maintenance: true, maintenanceMessage: message } : { maintenanceMessage: message });
    setOn(saved.maintenance);
    setSavedMessage(saved.maintenanceMessage);
    toast(popup === "on" ? "Maintenance mode is on" : "Message updated");
    setPopup(null);
  };

  const active = on === true;

  return (
    <>
      <div
        className={`flex items-center gap-3 rounded-xl border bg-white px-3.5 py-2.5 shadow-sm sm:gap-4 sm:px-4 ${
          active ? "border-amber-300 ring-2 ring-amber-200" : "border-slate-200"
        }`}
      >
        <Wrench size={22} className={`flex-shrink-0 ${active ? "text-amber-600" : "text-slate-700"}`} />
        <div className="min-w-0 leading-tight">
          <div className="text-[13px] font-bold text-slate-900 sm:text-sm">Maintenance mode</div>
          <div className={`mt-0.5 truncate text-[11px] sm:text-xs ${error ? "text-rose-600" : active ? "font-medium text-amber-600" : "text-slate-500"}`}>
            {error ? "Couldn't load" : on === null ? "Loading…" : active ? "ON — players see the maintenance page" : "Off — the site is open to players"}
          </div>
          {active && (
            <button
              type="button"
              onClick={() => setPopup("edit")}
              disabled={saving}
              className="mt-0.5 text-[11px] font-semibold text-sky-700 hover:text-sky-900 hover:underline disabled:opacity-50 sm:text-xs"
            >
              Edit message
            </button>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-label="Maintenance mode"
          aria-haspopup={active ? undefined : "dialog"}
          onClick={toggle}
          disabled={on === null || saving}
          className={`relative ml-auto inline-flex h-7 w-[52px] flex-shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:ml-2 ${
            active ? "bg-amber-500" : "bg-slate-300"
          }`}
        >
          <span className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition-transform ${active ? "translate-x-[26px]" : "translate-x-0.5"}`} />
        </button>
      </div>

      {popup && (
        <MaintenanceMessageDialog
          mode={popup}
          initial={popup === "edit" ? savedMessage : ""}
          onSend={send}
          onClose={() => setPopup(null)}
        />
      )}
    </>
  );
}

/** The popup: the message players will see (required) and "Send message". */
function MaintenanceMessageDialog({
  mode,
  initial,
  onSend,
  onClose,
}: {
  mode: "on" | "edit";
  initial: string;
  onSend: (message: string) => Promise<void>;
  onClose: () => void;
}) {
  const [message, setMessage] = useState(initial);
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const trimmed = message.trim();
  const valid = trimmed.length >= MESSAGE_MIN;
  const unchanged = mode === "edit" && trimmed === initial.trim();

  useEffect(() => {
    textRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid || unchanged || sending) return;
    setSending(true);
    setFailed(false);
    try {
      await onSend(trimmed);
    } catch {
      // the popup stays open with the text — nothing was switched on
      setFailed(true);
      setSending(false);
    }
  };

  const title = mode === "on" ? "Turn on maintenance mode" : "Edit maintenance message";

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-end justify-center p-0 font-plex sm:items-center sm:p-4" role="presentation">
      {/* a click outside closes it — nothing changes */}
      <button type="button" aria-label="Close" onClick={() => !sending && onClose()} className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]" />
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="maintenance-dialog-title"
        onSubmit={submit}
        className="relative w-full max-w-lg overflow-hidden rounded-t-xl bg-white shadow-2xl sm:rounded-xl"
      >
        <div className="flex h-[60px] items-center gap-3 bg-gradient-to-r from-[#0b1f3c] via-[#132f58] to-[#1c4078] px-4 text-white">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-white/10 text-amber-300 ring-1 ring-white/10">
            <Wrench size={19} />
          </span>
          <h2 id="maintenance-dialog-title" className="flex-1 text-base font-bold sm:text-lg">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-4 sm:p-5">
          {mode === "on" && (
            <div className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-800">
              <TriangleAlert size={18} className="mt-0.5 flex-shrink-0 text-amber-600" />
              <p>
                Players will see this message and can't log in or play until you turn it off. You and your vendors keep full access.
              </p>
            </div>
          )}

          <div className={`flex items-end justify-between gap-3 ${mode === "on" ? "mt-4" : ""}`}>
            <label htmlFor="maintenance-message" className="text-[13px] font-semibold text-slate-800 sm:text-sm">
              Message players will see <span className="text-rose-600">*</span>
            </label>
            {mode === "on" && (
              <button
                type="button"
                onClick={() => {
                  setMessage(DEFAULT_MAINTENANCE_MESSAGE);
                  textRef.current?.focus();
                }}
                className="text-xs font-semibold text-sky-700 hover:text-sky-900 hover:underline"
              >
                Use the standard message
              </button>
            )}
          </div>
          <textarea
            ref={textRef}
            id="maintenance-message"
            value={message}
            required
            maxLength={MESSAGE_MAX}
            onChange={(e) => setMessage(e.target.value)}
            onBlur={() => setTouched(true)}
            placeholder="e.g. We're updating the games. We'll be back in about 30 minutes."
            rows={4}
            disabled={sending}
            aria-invalid={touched && !valid}
            className={`mt-2 w-full resize-none rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
              touched && !valid ? "border-rose-400 focus:ring-rose-100" : "border-slate-300 focus:border-sky-400 focus:ring-sky-100"
            }`}
          />
          <div className="mt-1 flex items-start justify-between gap-3 text-xs">
            <span className={touched && !valid ? "text-rose-600" : "text-slate-500"}>
              {touched && !valid
                ? `Please write a message for players (at least ${MESSAGE_MIN} characters).`
                : mode === "on"
                  ? "Maintenance starts only when you press Send message."
                  : "Players see the new text right away."}
            </span>
            <span className="flex-shrink-0 tabular-nums text-slate-500">
              {message.length}/{MESSAGE_MAX}
            </span>
          </div>

          {failed && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-600">Couldn't save. Please try again — nothing was changed.</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            disabled={sending}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!valid || unchanged || sending}
            className="rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-md shadow-sky-500/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:brightness-100"
          >
            {sending ? "Sending…" : mode === "on" ? "Send message" : "Update message"}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
