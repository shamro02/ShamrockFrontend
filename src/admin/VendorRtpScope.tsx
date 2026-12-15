import { ReactNode, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import axios from "axios";
import { useAuth } from "../context/AuthContext";
import { adminApi, type Vendor } from "./adminApi";
import {
  RTP_TABLE_SAVED_EVENT,
  getAdminRtpTables,
  releaseAdminRtpVendor,
  resetVendorRtpConfig,
  setAdminRtpVendor,
} from "../games/shared/serverRtpConfig";

/** A page's own status / reset, when "does this Vendor have its own document" isn't the answer. */
export interface VendorScopeHandlers {
  isCustom: (vendorId: string) => Promise<boolean>;
  reset: (vendorId: string) => Promise<void>;
}

/**
 * "Settings for" picker at the top of a game's RTP page (Super Admin only): "All vendors (default)"
 * edits the shared settings every Vendor plays by default; picking a Vendor edits that Vendor's own
 * settings for this game — its own table 1, table 2 and toggle (see RtpTableSwitcher) — which only
 * its players get. A Vendor without its own settings starts from a copy of the shared ones, and
 * "Back to default" deletes its own settings again.
 *
 * The picked Vendor is kept in the URL (?vendor=<id>) so the Vendors page can link straight to it.
 *
 * `gameId` is the backend RTP config id ("keno" for every Keno page). `handlers` replaces the status /
 * reset: the fish game stores its settings differently, and the Keno games share one document.
 */
export function VendorRtpScope({
  gameId,
  children,
  handlers,
}: {
  gameId: string;
  children: ReactNode;
  handlers?: VendorScopeHandlers;
}) {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [params, setParams] = useSearchParams();
  const vendorId = isAdmin ? params.get("vendor") || null : null;
  /** This picker's identity — see releaseAdminRtpVendor. */
  const [owner] = useState(() => ({}));
  // Set on every render, before the page below mounts, so its first load reads the right Vendor.
  setAdminRtpVendor(vendorId, owner);
  useEffect(() => () => releaseAdminRtpVendor(owner), [owner]);

  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [custom, setCustom] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [pageKey, setPageKey] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    adminApi
      .listVendors("active")
      .then(setVendors)
      .catch(() => setVendors([]));
  }, [isAdmin]);

  const refresh = () => {
    if (!vendorId) {
      setCustom(null);
      return;
    }
    const check = handlers ? handlers.isCustom(vendorId) : getAdminRtpTables(gameId).then((t) => t.custom);
    check.then(setCustom).catch(() => setCustom(null));
  };

  useEffect(() => {
    refresh();
    window.addEventListener(RTP_TABLE_SAVED_EVENT, refresh);
    return () => window.removeEventListener(RTP_TABLE_SAVED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vendorId, gameId]);

  if (!isAdmin) return <>{children}</>;

  function pick(next: string) {
    setMessage(null);
    const p = new URLSearchParams(params);
    if (next) p.set("vendor", next);
    else p.delete("vendor");
    setParams(p, { replace: true });
  }

  async function backToDefault() {
    if (!vendorId || busy) return;
    const name = vendors.find((v) => v._id === vendorId)?.username ?? "this vendor";
    if (!window.confirm(`Delete ${name}'s own settings for this game? Its players go back to the default settings.`)) return;
    setBusy(true);
    setMessage(null);
    try {
      if (handlers) await handlers.reset(vendorId);
      else await resetVendorRtpConfig(gameId, vendorId);
      setCustom(false);
      setPageKey((k) => k + 1);
      setMessage({ text: `${name} now plays the default settings (from its players' next game load).` });
    } catch (err) {
      const reason = axios.isAxiosError(err) ? (err.response?.data as { error?: string } | undefined)?.error : undefined;
      setMessage({ text: reason ?? "Couldn't reset — try again.", error: true });
    } finally {
      setBusy(false);
    }
  }

  const picked = vendors.find((v) => v._id === vendorId);

  return (
    <div>
      <div
        className={`mb-4 max-w-4xl rounded-xl border p-4 ${vendorId ? "border-amber-300 bg-amber-50/70" : "border-slate-200 bg-white"}`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-semibold text-slate-700" htmlFor="rtp-vendor-scope">
            Settings for:
          </label>
          <select
            id="rtp-vendor-scope"
            value={vendorId ?? ""}
            onChange={(e) => pick(e.target.value)}
            className="min-w-[240px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            <option value="">All vendors (default)</option>
            {vendors.map((v) => (
              <option key={v._id} value={v._id}>
                {v.fullName ? `${v.fullName} (${v.username})` : v.username}
              </option>
            ))}
            {vendorId && !picked && <option value={vendorId}>Vendor {vendorId.slice(-4)}</option>}
          </select>

          {vendorId && custom !== null && (
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                custom ? "bg-amber-200 text-amber-900" : "bg-slate-200 text-slate-700"
              }`}
            >
              {custom ? "Own settings" : "Using the default — saving creates its own settings"}
            </span>
          )}

          {vendorId && custom && (
            <button
              type="button"
              onClick={() => void backToDefault()}
              disabled={busy}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Back to default
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-600">
          {vendorId ? (
            <>
              Everything below — RTP, tables and the table toggle — applies <b>only to {picked?.username ?? "this vendor"}'s players</b>. Other
              vendors are not affected.
            </>
          ) : (
            <>Editing the default settings — every vendor without its own settings for this game plays these.</>
          )}
        </p>
        {message && <p className={`mt-2 text-sm font-medium ${message.error ? "text-rose-600" : "text-emerald-700"}`}>{message.text}</p>}
      </div>

      <div key={`${vendorId ?? "default"}-${pageKey}`}>{children}</div>
    </div>
  );
}
