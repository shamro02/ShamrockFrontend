import { ReactNode, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import axios from "axios";
import { Store } from "lucide-react";
import { SearchSelect } from "./tableUi";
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
 * reset: Tiger Strike stores its settings differently, and the Keno games share one document.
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

  const vendorOptions = [
    { id: "", label: "All vendors (default)" },
    ...vendors.map((v) => ({ id: v._id, label: v.fullName ? `${v.fullName} (${v.username})` : v.username })),
    ...(vendorId && !picked ? [{ id: vendorId, label: `Vendor ${vendorId.slice(-4)}` }] : []),
  ];

  return (
    <div>
      <div
        className={`mb-3 rounded-xl border px-3 py-2.5 shadow-[0_6px_20px_rgba(15,23,42,0.08)] ${
          vendorId ? "border-amber-300 bg-amber-50" : "border-slate-300/70 bg-white"
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${vendorId ? "bg-amber-200 text-amber-800" : "bg-sky-50 text-sky-600"}`}>
              <Store size={15} />
            </span>
            Settings for
          </span>
          <SearchSelect
            label="Settings for"
            value={vendorId ?? ""}
            options={vendorOptions}
            onChange={(id) => pick(id)}
            placeholder="All vendors (default)"
            className="w-full sm:w-[300px]"
          />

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
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:border-sky-400 hover:bg-sky-50 disabled:opacity-50"
            >
              Back to default
            </button>
          )}
          <p className="min-w-0 basis-full text-xs text-slate-600 xl:basis-auto xl:flex-1 xl:text-right">
            {vendorId ? (
              <>
                Everything below — RTP, tables and the table toggle — applies <b>only to {picked?.username ?? "this vendor"}'s players</b>. Other
                vendors are not affected.
              </>
            ) : (
              <>Editing the default settings — every vendor without its own settings for this game plays these.</>
            )}
          </p>
        </div>
        {message && <p className={`mt-1.5 text-sm font-medium ${message.error ? "text-rose-600" : "text-emerald-700"}`}>{message.text}</p>}
      </div>

      <div key={`${vendorId ?? "default"}-${pageKey}`}>{children}</div>
    </div>
  );
}
