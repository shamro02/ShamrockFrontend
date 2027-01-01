import { useEffect, useRef, useState } from "react";
import { Check, ClipboardCopy, Copy, Eye, EyeOff, KeyRound, Link2, UserRound } from "lucide-react";
import { Modal, CANCEL_BUTTON } from "./accountUi";
import { STAFF_LOGIN_PATHS, portalForRole } from "./vendorPath";

/**
 * "Login details" — a distributor's, sub-distributor's or vendor's login link, username and password
 * in one popup, with "Copy data" for a ready-to-send welcome message. Opened from the row's key icon
 * (AdminPartnersPage, AdminAddVendorPage) and right after an account is added.
 *
 * The password is whatever the server sends: only the Super Admin and the account's own parent ever
 * get it (backEnd vendorsController / partnersController). An account from before passwords were
 * stored — or a viewer who may not see it — has none: shown as "Not available", left out of the copy.
 */

/** The website's name in the welcome message: VITE_SITE_NAME when the build sets it. */
export const SITE_NAME = (import.meta.env.VITE_SITE_NAME ?? "").trim() || "Shamrock Spin";

export type LoginDetails = {
  role: "distributor" | "sub_distributor" | "vendor";
  username: string;
  /** null = not stored / not allowed to see it */
  password: string | null;
  /** true: the account was just added (the popup says so) */
  fresh?: boolean;
  /** false: the viewer may not see passwords (not the Super Admin, no "View passwords") — the note says so */
  canView?: boolean;
};

/** This account's login page on this website: /distributors-hub or /vendor. */
export const loginLinkFor = (role: LoginDetails["role"]) => `${window.location.origin}${STAFF_LOGIN_PATHS[portalForRole(role)]}`;

/** The message "Copy data" puts on the clipboard. */
export function welcomeMessage(d: LoginDetails): string {
  const what = d.password ? "login link, username and password" : "login link and username";
  const lines = [`Welcome to ${SITE_NAME}! Below are your ${what}.`, "", "Login Link:", loginLinkFor(d.role), "", "Username:", d.username];
  if (d.password) lines.push("", "Password:", d.password);
  return lines.join("\n");
}

/** The clipboard — also on a plain http:// address, where navigator.clipboard isn't there. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* the fallback below */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

const ROLE_LABEL: Record<LoginDetails["role"], string> = {
  distributor: "Distributor",
  sub_distributor: "Sub-distributor",
  vendor: "Vendor",
};

/** One read-only field with its own copy button. */
function Field({
  id,
  label,
  icon: Icon,
  value,
  mono,
  secret,
  copied,
  onCopy,
}: {
  id: string;
  label: string;
  icon: typeof Link2;
  value: string | null;
  mono?: boolean;
  secret?: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  const [shown, setShown] = useState(false);
  const missing = value === null;
  return (
    <div>
      <label htmlFor={id} className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        <Icon size={13} />
        {label}
      </label>
      <div className={`flex h-11 items-center gap-1 rounded-lg border pl-3 pr-1 ${missing ? "border-dashed border-slate-300 bg-slate-50" : "border-slate-300/80 bg-white shadow-sm"}`}>
        <input
          id={id}
          readOnly
          value={missing ? "Not available" : secret && !shown ? "•".repeat(Math.min(value.length, 12)) : value}
          onFocus={(e) => !missing && (!secret || shown) && e.currentTarget.select()}
          className={`min-w-0 flex-1 bg-transparent text-[15px] outline-none ${missing ? "italic text-slate-400" : "text-slate-800"} ${mono && !missing ? "font-mono" : ""}`}
        />
        {secret && !missing && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? "Hide password" : "Show password"}
            title={shown ? "Hide" : "Show"}
            className="flex h-9 w-9 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            {shown ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        )}
        {!missing && (
          <button
            type="button"
            onClick={onCopy}
            aria-label={`Copy the ${label.toLowerCase()}`}
            title={copied ? "Copied" : "Copy"}
            className={`flex h-9 w-9 items-center justify-center rounded-md transition ${copied ? "text-emerald-600" : "text-slate-500 hover:bg-sky-50 hover:text-sky-700"}`}
          >
            {copied ? <Check size={17} /> : <Copy size={16} />}
          </button>
        )}
      </div>
    </div>
  );
}

export function LoginDetailsModal({ details, onClose }: { details: LoginDetails; onClose: () => void }) {
  const link = loginLinkFor(details.role);
  // which copy button just worked ("all" = Copy data), or a failure
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (what: string, text: string) => {
    const ok = await copyText(text);
    setFailed(!ok);
    setCopied(ok ? what : null);
    window.clearTimeout(timer.current);
    if (ok) timer.current = window.setTimeout(() => setCopied(null), 2500);
  };

  return (
    <Modal
      title={details.fresh ? `${ROLE_LABEL[details.role]} added` : "Login details"}
      subtitle={
        <>
          {ROLE_LABEL[details.role]} <b className="font-semibold text-slate-700">{details.username}</b>
          {details.fresh ? " — send these details to the account owner." : ""}
        </>
      }
      onClose={onClose}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          {copied === "all" && (
            <span role="status" className="flex items-center gap-1.5 text-sm font-medium text-emerald-600 sm:mr-auto">
              <Check size={16} />
              Copied — ready to paste
            </span>
          )}
          {failed && (
            <span role="alert" className="text-sm font-medium text-rose-600 sm:mr-auto">
              Couldn't copy — select the text and copy it yourself.
            </span>
          )}
          <button type="button" onClick={onClose} className={CANCEL_BUTTON}>
            Close
          </button>
          <button
            type="button"
            onClick={() => void copy("all", welcomeMessage(details))}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-blue-700 px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
          >
            {copied === "all" ? <Check size={16} /> : <ClipboardCopy size={16} />}
            {copied === "all" ? "Copied!" : "Copy data"}
          </button>
        </div>
      }
    >
      <div className="space-y-3.5">
        <Field id="login-details-link" label="Login link" icon={Link2} value={link} copied={copied === "link"} onCopy={() => void copy("link", link)} />
        <Field
          id="login-details-username"
          label="Username"
          icon={UserRound}
          value={details.username}
          mono
          copied={copied === "username"}
          onCopy={() => void copy("username", details.username)}
        />
        <Field
          id="login-details-password"
          label="Password"
          icon={KeyRound}
          value={details.password}
          mono
          secret
          copied={copied === "password"}
          onCopy={() => details.password && void copy("password", details.password)}
        />
        {!details.password &&
          (details.canView === false ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
              Passwords are shown only to the Super Admin and to accounts the Super Admin gave the <b>View passwords</b> permission — yours
              doesn't have it. "Copy data" leaves the password out.
            </p>
          ) : (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
              This password wasn't saved (it was set before passwords were stored). Use <b>Reset password</b> to make a new one. "Copy data" leaves it
              out.
            </p>
          ))}
      </div>
    </Modal>
  );
}
