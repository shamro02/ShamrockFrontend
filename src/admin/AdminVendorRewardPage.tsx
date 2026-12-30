import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Download, Gift, History, Info, RotateCcw, Search, TriangleAlert, X } from "lucide-react";
import Swal from "sweetalert2";
import { apiError, escapeHtml, swalStyle } from "./accountUi";
import { adminApi, type VendorRewardRow, type VendorRewards } from "./adminApi";
import { formatBalance, formatFullDateTime } from "./format";
import { useLiveRefresh } from "./liveEvents";
import { CARD, CONTROL, DateRangePicker, GRAY_HEAD, GRAY_ICON, LabelSelect, SearchSelect, Skel, SkeletonRows, SortIcon, useFitHeight } from "./tableUi";

/**
 * Vendor → Vendor Reward (Super Admin only): choose a sub-distributor, then its vendor, and give an
 * amount. The vendor's benchmark pool goes up by it and its house hold goes down by it (below 0 too);
 * its Game Hold segments do the rest.
 * The history below is filtered and sorted on the loaded list.
 */

/** The choice for vendors that aren't under a sub-distributor. */
const NO_SUB = "none";

const signed = (n: number) => (n < 0 ? `−${formatBalance(Math.abs(n))}` : formatBalance(n));
const moneyClass = (n: number) => (n < 0 ? "text-rose-600" : "text-slate-800");

type SortKey = "date" | "vendor" | "amount" | "hold" | "house" | "by";
const COLUMNS: { key: SortKey; label: string; value: (r: VendorRewardRow) => number | string }[] = [
  { key: "date", label: "Date", value: (r) => new Date(r.createdAt).getTime() },
  { key: "vendor", label: "Vendor", value: (r) => r.vendor.toLowerCase() },
  { key: "amount", label: "Amount", value: (r) => r.amount },
  { key: "hold", label: "Benchmark after", value: (r) => r.holdAfter },
  { key: "house", label: "House hold after", value: (r) => r.housePoolAfter },
  { key: "by", label: "Given by", value: (r) => r.createdBy.toLowerCase() },
];

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const FIELD_LABEL = "mb-1 block text-xs font-semibold text-slate-700 sm:text-[13px]";

export function AdminVendorRewardPage() {
  const [data, setData] = useState<VendorRewards | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [subId, setSubId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);

  // history filters
  const [search, setSearch] = useState("");
  const [dates, setDates] = useState<{ from: string; to: string } | null>(null);
  const [givenBy, setGivenBy] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "date", dir: "desc" });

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

  const subOptions = [
    ...(data?.subDistributors ?? []).map((s) => ({ id: s.id, label: s.username })),
    ...(hasUnassigned ? [{ id: NO_SUB, label: "No sub-distributor" }] : []),
  ];
  const vendorOptions = [{ id: "", label: subId && vendors.length === 0 ? "No vendors here" : "Choose…" }, ...vendors.map((v) => ({ id: v.vendorId, label: v.vendor }))];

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

  // ---- history ----
  const history = data?.history ?? [];
  const givers = useMemo(() => [...new Set(history.map((h) => h.createdBy))].sort((a, b) => a.localeCompare(b)), [history]);
  const query = search.trim().toLowerCase();
  const filtersOn = query !== "" || dates !== null || givenBy !== "";
  const rows = useMemo(() => {
    const from = dates ? new Date(`${dates.from}T00:00:00`).getTime() : null;
    const to = dates ? new Date(`${dates.to}T00:00:00`).getTime() + 864e5 : null;
    const list = history.filter((h) => {
      const at = new Date(h.createdAt).getTime();
      return (!query || h.vendor.toLowerCase().includes(query)) && (!givenBy || h.createdBy === givenBy) && (from === null || at >= from) && (to === null || at < to);
    });
    const col = COLUMNS.find((c) => c.key === sort.key)!;
    const k = sort.dir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = col.value(a);
      const y = col.value(b);
      return (typeof x === "string" ? x.localeCompare(String(y)) : x - (y as number)) * k;
    });
  }, [history, query, givenBy, dates, sort]);
  const resetFilters = () => {
    setSearch("");
    setDates(null);
    setGivenBy("");
    setSort({ key: "date", dir: "desc" });
  };
  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "vendor" || key === "by" ? "asc" : "desc" }));
  const count = `${rows.length}${rows.length !== history.length ? ` of ${history.length}` : ""} ${history.length === 1 ? "reward" : "rewards"}`;

  const exportCsv = () => {
    const lines = [
      ["Date", "Vendor", "Amount", "Benchmark after", "House hold after", "Given by"].join(","),
      ...rows.map((h) => [formatFullDateTime(h.createdAt), h.vendor, h.amount, h.holdAfter, h.housePoolAfter, h.createdBy].map(csvCell).join(",")),
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `vendor-rewards-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // the history table fills the rest of the screen (under it: the count); only the table scrolls
  const tableBox = useRef<HTMLDivElement>(null);
  const footBox = useRef<HTMLDivElement>(null);
  const tableMax = useFitHeight(tableBox, footBox);
  const td = "whitespace-nowrap px-3 py-1 sm:py-1.5";

  return (
    <div className="space-y-2 sm:space-y-3">
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {/* Give reward */}
      {/* not overflow-hidden: the dropdown lists must be able to open below this short card */}
      <form onSubmit={give} className={`relative z-20 ${CARD}`}>
        <div className={`flex items-center gap-3 rounded-t-xl px-3 py-2.5 sm:h-[52px] sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
            <Gift className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
          </span>
          <h2 className="truncate text-base font-bold text-white sm:text-lg">Give reward</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 px-3 py-3 sm:grid-cols-2 sm:px-4 xl:grid-cols-[1fr_1fr_1fr_auto] xl:items-end">
          <div>
            <span className={FIELD_LABEL}>Sub-distributor</span>
            <SearchSelect
              label="Sub-distributor"
              value={subId}
              options={subOptions}
              placeholder="Search sub-distributor…"
              emptyText="No sub-distributor matches"
              onChange={(v) => {
                setSubId(v);
                setVendorId("");
              }}
              disabled={!data}
            />
          </div>
          <div>
            <span className={FIELD_LABEL}>Vendor</span>
            <LabelSelect label="Vendor" labelShown="never" value={vendorId} options={vendorOptions} onChange={setVendorId} disabled={!subId} />
          </div>
          <div>
            <label htmlFor="reward-amount" className={FIELD_LABEL}>
              Amount
            </label>
            <div className={`flex items-stretch overflow-hidden ${CONTROL}`}>
              <span className="flex items-center border-r border-slate-300/80 bg-slate-50 px-3 font-semibold text-slate-600">$</span>
              <input
                id="reward-amount"
                type="number"
                min="0.01"
                max="100000"
                step="0.01"
                inputMode="decimal"
                placeholder="0.00"
                className="h-full min-w-0 flex-1 bg-transparent px-3 tabular-nums placeholder:text-slate-400 focus:outline-none"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={!vendor || !vendor.holdOn || !valid || saving}
            className="flex h-10 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-8 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:col-span-2 xl:col-span-1"
          >
            <Gift size={16} />
            {saving ? "Giving…" : "Give"}
          </button>
        </div>

        {vendor && (
          <dl className="mx-3 mb-3 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:mx-4 sm:grid-cols-3">
            {[
              { label: "Benchmark pool", now: vendor.hold, after: vendor.hold + value },
              { label: "House hold", now: vendor.housePool, after: vendor.housePool - value },
            ].map((p) => (
              <div key={p.label}>
                <dt className="text-xs font-medium text-slate-500">{p.label}</dt>
                <dd className={`font-semibold tabular-nums ${moneyClass(p.now)}`}>
                  {signed(p.now)}
                  {valid && vendor.holdOn && <span className={`ml-1 ${moneyClass(p.after)}`}>→ {signed(p.after)}</span>}
                </dd>
              </div>
            ))}
            <div>
              <dt className="text-xs font-medium text-slate-500">Reward still to be won</dt>
              <dd className="font-semibold tabular-nums text-slate-800">{formatBalance(vendor.rewardLeft)}</dd>
            </div>
          </dl>
        )}
        {vendor && !vendor.holdOn && (
          <p className="mx-3 mb-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 sm:mx-4">
            <TriangleAlert size={16} className="flex-shrink-0" />
            Game Hold is off for this vendor. Switch it on first on the Game Hold page.
          </p>
        )}

        <p className="flex items-start gap-2 rounded-b-xl border-t border-slate-200 bg-sky-50/60 px-3 py-2 text-xs text-slate-700 sm:items-center sm:px-4 sm:text-[13px]">
          <Info size={16} className="mt-0.5 flex-shrink-0 text-sky-600 sm:mt-0" />
          The amount raises the benchmark pool and reduces the selected vendor's house hold. Choose the sub-distributor, the vendor and the amount to give it.
        </p>
      </form>

      {/* Reward history */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2.5 sm:h-[52px] sm:flex-nowrap sm:px-4 sm:py-0 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <History className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Reward history</h2>
            <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">{data ? count : "…"}</span>
          </div>
          <button
            type="button"
            onClick={exportCsv}
            disabled={rows.length === 0}
            className="ml-auto flex h-8 flex-shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-3 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50 sm:h-9 sm:px-4"
          >
            <Download size={16} />
            Export
          </button>
        </div>

        {/* history filters */}
        <div className="grid grid-cols-2 gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-4 md:grid-cols-4 xl:flex xl:items-stretch">
          <label className={`col-span-2 flex items-center gap-2.5 px-3 md:col-span-1 xl:min-w-0 xl:flex-[1.3] ${CONTROL}`}>
            <Search size={17} className="flex-shrink-0 text-slate-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search vendor..."
              aria-label="Search the history by vendor"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent placeholder:text-slate-400 focus:outline-none"
            />
            {search && (
              <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="text-slate-400 hover:text-slate-600">
                <X size={16} />
              </button>
            )}
          </label>
          <DateRangePicker value={dates} onApply={setDates} onClear={() => setDates(null)} placeholder="Date range" className="col-span-1 xl:min-w-0 xl:flex-1" />
          <LabelSelect
            label="Given by"
            value={givenBy}
            options={[{ id: "", label: "All users" }, ...givers.map((g) => ({ id: g, label: g }))]}
            onChange={setGivenBy}
            className="col-span-1 xl:min-w-0 xl:flex-1"
          />
          <button
            type="button"
            onClick={resetFilters}
            disabled={!filtersOn && sort.key === "date" && sort.dir === "desc"}
            className={`col-span-2 flex items-center justify-center gap-2 px-3 font-medium disabled:opacity-60 md:col-span-1 xl:flex-none 2xl:px-4 ${CONTROL}`}
          >
            <RotateCcw size={16} className="text-slate-600" />
            Reset filters
          </button>
        </div>

        <div ref={tableBox} className="flex flex-col overflow-auto overscroll-contain" style={tableMax ? { height: tableMax } : undefined}>
          <table className="w-full min-w-[760px] border-separate border-spacing-0 text-left text-sm sm:text-base">
            <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:bg-slate-100 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {COLUMNS.map((c) => (
                  <th key={c.key} aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className="whitespace-nowrap px-3 py-2 first:pl-4">
                    <button type="button" onClick={() => toggleSort(c.key)} className="flex items-center gap-1.5 uppercase hover:text-slate-900">
                      {c.label}
                      <SortIcon dir={sort.key === c.key ? sort.dir : null} />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {!data && !error && <SkeletonRows cols={COLUMNS.length} cell={td} firstCell={`${td} pl-4`} />}
              {rows.map((h, i) => (
                <tr key={h.id} className={`transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                  <td className={`${td} pl-4 text-[13px] tabular-nums text-slate-600 sm:text-sm`}>{formatFullDateTime(h.createdAt)}</td>
                  <td className={`${td} font-semibold text-slate-900`}>{h.vendor}</td>
                  <td className={`${td} font-semibold tabular-nums text-emerald-600`}>{formatBalance(h.amount)}</td>
                  <td className={`${td} tabular-nums text-slate-700`}>{signed(h.holdAfter)}</td>
                  <td className={`${td} tabular-nums ${moneyClass(h.housePoolAfter)}`}>{signed(h.housePoolAfter)}</td>
                  <td className={`${td} text-slate-700`}>{h.createdBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {((!data && error) || (data && rows.length === 0)) && (
            <div className="flex flex-1 items-center justify-center bg-white px-3 py-8 text-center">
              {!data ? (
                <p className="text-sm text-slate-500">{error ? "—" : "Loading…"}</p>
              ) : history.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5">
                  <Gift className="h-10 w-10 text-sky-500" strokeWidth={1.8} />
                  <p className="text-lg font-bold text-slate-900">No rewards given yet</p>
                  <p className="text-sm text-slate-500">Give a reward to a vendor's players to see it here.</p>
                </div>
              ) : (
                <p className="text-sm text-slate-500">No rewards match these filters.</p>
              )}
            </div>
          )}
        </div>

        <div ref={footBox} className="border-t border-slate-200 bg-white px-3 py-2 sm:px-4">
          <p className="text-sm text-slate-600">{data ? count : <Skel className="w-28" />}</p>
        </div>
      </section>
    </div>
  );
}
