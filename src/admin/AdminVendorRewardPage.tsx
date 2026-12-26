import { FormEvent, useEffect, useRef, useState } from "react";
import { Gift } from "lucide-react";
import Swal from "sweetalert2";
import { AdminPageHeader } from "./AdminPageHeader";
import { INPUT, LABEL, apiError, escapeHtml, swalStyle } from "./accountUi";
import { adminApi, type VendorRewards } from "./adminApi";
import { formatBalance, formatFullDateTime } from "./format";
import { useLiveRefresh } from "./liveEvents";

/**
 * Vendor → Vendor Reward (Super Admin only): choose a sub-distributor, then its vendor, and give an
 * amount. The vendor's benchmark pool goes up by it and its house hold goes down by it (below 0 too);
 * its Game Hold segments do the rest.
 */

/** The choice for vendors that aren't under a sub-distributor. */
const NO_SUB = "none";

const signed = (n: number) => (n < 0 ? `−${formatBalance(Math.abs(n))}` : formatBalance(n));
const moneyClass = (n: number) => (n < 0 ? "text-rose-600" : "text-slate-800");

export function AdminVendorRewardPage() {
  const [data, setData] = useState<VendorRewards | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subId, setSubId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  // only the newest load counts: a slower, older answer never puts old numbers back
  const latest = useRef(0);
  const load = () => {
    const mine = ++latest.current;
    return adminApi
      .getVendorRewards()
      .then((d) => {
        if (mine !== latest.current) return;
        setData(d);
        setError(null);
      })
      .catch((err) => {
        if (mine === latest.current) setError(apiError(err, "Couldn't load the vendors."));
      });
  };

  useEffect(() => {
    void load();
  }, []);
  // live: the pools follow the players' spins, and rewards given on another screen show up too
  useLiveRefresh(() => void load(), { delayMs: 1000, types: ["spin", "balance", "vendor"] });

  const known = new Set(data?.subDistributors.map((s) => s.id));
  const subOf = (id: string | null) => (id && known.has(id) ? id : NO_SUB);
  const vendors = (data?.vendors ?? []).filter((v) => subId && subOf(v.subDistributorId) === subId);
  const hasUnassigned = (data?.vendors ?? []).some((v) => subOf(v.subDistributorId) === NO_SUB);
  const vendor = vendors.find((v) => v.vendorId === vendorId) ?? null;
  const value = Math.round(Number(amount) * 100) / 100;
  const valid = amount.trim() !== "" && Number.isFinite(value) && value >= 0.01;

  const give = async (e: FormEvent) => {
    e.preventDefault();
    if (!vendor || !vendor.holdOn || !valid || saving) return;
    setSaving(true);
    try {
      const ok = await Swal.fire({
        ...swalStyle,
        icon: "question",
        title: "Give this reward?",
        html: `<b>${formatBalance(value)}</b> to <b>${escapeHtml(vendor.vendor)}</b>'s players, from its house hold.`,
        showCancelButton: true,
        confirmButtonText: "Give",
      });
      if (!ok.isConfirmed) return;
      await adminApi.giveVendorReward(vendor.vendorId, value);
      setAmount("");
      await load();
      void Swal.fire({ ...swalStyle, icon: "success", title: "Reward given", timer: 1500, showConfirmButton: false });
    } catch (err) {
      void Swal.fire({ ...swalStyle, icon: "error", title: "Not given", text: apiError(err, "Couldn't give the reward.") });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <AdminPageHeader
        title="Vendor Reward"
        description="Give a vendor's players an amount to win. The benchmark pool goes up by it, and the vendor's house hold goes down by it."
      />
      {error && <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      {!data && !error && <p className="text-sm text-slate-500">Loading…</p>}

      {data && (
        <>
          <form onSubmit={give} className="mb-6 max-w-3xl rounded-xl border border-slate-200 bg-white p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="reward-sub" className={LABEL}>
                  Sub-distributor
                </label>
                <select
                  id="reward-sub"
                  className={INPUT}
                  value={subId}
                  onChange={(e) => {
                    setSubId(e.target.value);
                    setVendorId("");
                  }}
                >
                  <option value="">Choose…</option>
                  {data.subDistributors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.username}
                    </option>
                  ))}
                  {hasUnassigned && <option value={NO_SUB}>No sub-distributor</option>}
                </select>
              </div>
              <div>
                <label htmlFor="reward-vendor" className={LABEL}>
                  Vendor
                </label>
                <select id="reward-vendor" className={INPUT} value={vendorId} disabled={!subId} onChange={(e) => setVendorId(e.target.value)}>
                  <option value="">{subId && vendors.length === 0 ? "No vendors here" : "Choose…"}</option>
                  {vendors.map((v) => (
                    <option key={v.vendorId} value={v.vendorId}>
                      {v.vendor}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="reward-amount" className={LABEL}>
                  Amount
                </label>
                <input
                  id="reward-amount"
                  type="number"
                  min="0.01"
                  max="100000"
                  step="0.01"
                  inputMode="decimal"
                  className={INPUT}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
            </div>

            {vendor && (
              <dl className="mt-4 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-3">
                {[
                  { label: "Benchmark pool", now: vendor.hold, after: vendor.hold + value },
                  { label: "House hold", now: vendor.housePool, after: vendor.housePool - value },
                ].map((p) => (
                  <div key={p.label}>
                    <dt className="text-xs text-slate-500">{p.label}</dt>
                    <dd className={`font-semibold tabular-nums ${moneyClass(p.now)}`}>
                      {signed(p.now)}
                      {valid && vendor.holdOn && <span className={`ml-1 ${moneyClass(p.after)}`}>→ {signed(p.after)}</span>}
                    </dd>
                  </div>
                ))}
                <div>
                  <dt className="text-xs text-slate-500">Reward still to be won</dt>
                  <dd className="font-semibold tabular-nums text-slate-800">{formatBalance(vendor.rewardLeft)}</dd>
                </div>
              </dl>
            )}
            {vendor && !vendor.holdOn && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                Game Hold is off for this vendor. Switch it on first on the Game Hold page.
              </p>
            )}

            <button
              type="submit"
              disabled={!vendor || !vendor.holdOn || !valid || saving}
              className="mt-4 flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Gift size={16} />
              {saving ? "Giving…" : "Give"}
            </button>
          </form>

          <h2 className="mb-2 text-sm font-semibold text-slate-700">History</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-sky-700 text-left text-xs font-semibold uppercase tracking-wide text-white">
                <tr>
                  {["Date", "Vendor", "Amount", "Benchmark after", "House hold after", "Given by"].map((h) => (
                    <th key={h} className="whitespace-nowrap px-3 py-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white">
                {data.history.map((h) => (
                  <tr key={h.id} className="border-t border-slate-200 even:bg-slate-50 hover:bg-sky-50">
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{formatFullDateTime(h.createdAt)}</td>
                    <td className="px-3 py-2 font-medium text-slate-800">{h.vendor}</td>
                    <td className="px-3 py-2 font-semibold tabular-nums text-emerald-600">{formatBalance(h.amount)}</td>
                    <td className="px-3 py-2 tabular-nums text-slate-700">{signed(h.holdAfter)}</td>
                    <td className={`px-3 py-2 tabular-nums ${moneyClass(h.housePoolAfter)}`}>{signed(h.housePoolAfter)}</td>
                    <td className="px-3 py-2 text-slate-600">{h.createdBy}</td>
                  </tr>
                ))}
                {data.history.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                      No rewards given yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
