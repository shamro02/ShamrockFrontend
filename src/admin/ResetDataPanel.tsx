import { useEffect, useState } from "react";
import Swal from "sweetalert2";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { adminApi, type Vendor } from "./adminApi";
import { formatCount } from "./format";

/**
 * Super Admin → Overview → "Danger zone": Reset data. Sets balances to 0 and deletes spin / balance /
 * daily bonus / fish / jackpot / reward / forced-outcome history — every account (Super Admin,
 * Vendors, players) is kept. Can't be undone: it asks for "RESET" and the admin's password (the
 * server checks both again).
 *
 * "Reset data for" picks what: all data, one Vendor (its players, its own balance, its Game Hold
 * pools — every other Vendor untouched), or the players without a Vendor.
 */

const ERASED = [
  "Every balance (players, vendors and your own) → 0",
  "All spin history — every bet, win, wagered and won",
  "All balance history — money added / removed, starting balances",
  "Daily bonus history (everyone can collect a bonus again)",
  "Fish game sessions",
  "Jackpot pools → 0 and the jackpot winners list",
  "Player Rewards and forced outcomes (pending ones too)",
  "Withdrawal requests (pending ones too)",
  "Game Hold: every vendor's benchmark pool and house hold pool → 0 (back at segment 1) and the Hold Report history",
];
const KEPT =
  "Every account (Super Admin, vendors, players), passwords, profiles, vendor permissions and games, all game / RTP / jackpot / Game Hold settings and favourite games.";

/** One Vendor's data (`name` = its username), or the players without a Vendor (`name` = null). */
function vendorErased(name: string | null): string[] {
  const players = name ? `the players of ${name}` : "the players without a vendor";
  return [
    name ? `The balance of ${name} and of every one of its players → 0` : `The balance of every player without a vendor → 0`,
    `Spin history played under ${name ?? "no vendor"} — every bet, win, wagered and won`,
    `Balance history of ${name ? `${name} and its players` : players} — money added / removed, starting balances`,
    `Daily bonus history of ${players} (they can collect a bonus again)`,
    `Fish game sessions played under ${name ?? "no vendor"}`,
    `Player Rewards, forced outcomes and withdrawal requests of ${players} (pending ones too)`,
    `Game Hold: the benchmark pool and house hold pool of ${name ?? "the players without a vendor"} → 0 (back at segment 1) and its Hold Report history`,
  ];
}
const VENDOR_KEPT =
  "Every other vendor and its players (untouched), every account, the Game Hold setting and all game / RTP settings, and the jackpot (its pools and winners list are shared by all vendors).";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function ResetDataPanel({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  /** "all", a Vendor's id, or "none" (players without a Vendor). */
  const [target, setTarget] = useState("all");

  useEffect(() => {
    adminApi
      .listVendors("all")
      .then((list) => setVendors([...list].sort((a, b) => a.username.localeCompare(b.username))))
      .catch(() => setVendors([]));
  }, []);

  const vendor = vendors.find((v) => v._id === target) ?? null;
  const all = target === "all";
  /** What the reset is for, as said in titles / buttons. */
  const label = all ? "all data" : vendor ? vendor.username : "players without a vendor";

  const start = async () => {
    const erased = all ? ERASED : vendorErased(vendor ? vendor.username : null);
    const kept = all ? KEPT : VENDOR_KEPT;
    // 1. what will be erased
    const warn = await Swal.fire({
      title: all ? "Reset all data?" : `Reset the data of ${label}?`,
      icon: "warning",
      html: `<div style="text-align:left;font-size:14px;line-height:1.5">
        <p style="margin:0 0 6px"><b>This permanently erases:</b></p>
        <ul style="margin:0 0 10px 18px;padding:0;list-style:disc">${erased.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>
        <p style="margin:0 0 6px"><b>Kept:</b> ${esc(kept)}</p>
        <p style="margin:8px 0 0;color:#b91c1c"><b>This cannot be undone.</b> Make a database backup first.</p>
      </div>`,
      showCancelButton: true,
      confirmButtonText: "Continue",
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#000",
      background: "#ffffff",
      color: "#1e293b",
      focusCancel: true,
    });
    if (!warn.isConfirmed) return;

    // 2. type RESET + the admin's password
    const confirm = await Swal.fire({
      title: "Confirm reset",
      html: `<div style="text-align:left;font-size:14px">
        <label style="display:block;margin:4px 0">Type <b>RESET</b> to confirm</label>
        <input id="reset-word" class="swal2-input" style="margin:0;width:100%;box-sizing:border-box" autocomplete="off" autocapitalize="characters" placeholder="RESET" />
        <label style="display:block;margin:12px 0 4px">Your Super Admin password</label>
        <input id="reset-pass" type="password" class="swal2-input" style="margin:0;width:100%;box-sizing:border-box" autocomplete="current-password" placeholder="Password" />
      </div>`,
      showCancelButton: true,
      confirmButtonText: all ? "Reset everything to 0" : `Reset ${esc(label)} to 0`,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#000",
      background: "#ffffff",
      color: "#1e293b",
      focusConfirm: false,
      preConfirm: () => {
        const word = (document.getElementById("reset-word") as HTMLInputElement | null)?.value.trim() ?? "";
        const pass = (document.getElementById("reset-pass") as HTMLInputElement | null)?.value ?? "";
        if (word !== "RESET") return Swal.showValidationMessage("Type RESET (in capitals) to confirm");
        if (!pass) return Swal.showValidationMessage("Enter your password");
        return pass;
      },
    });
    if (!confirm.isConfirmed || typeof confirm.value !== "string") return;

    // 3. run it
    setBusy(true);
    try {
      const { summary } = await adminApi.resetAllData(confirm.value, target);
      const rows: [string, number][] = [
        ["Balances set to 0", summary.balancesReset],
        ["Spins deleted", summary.spinsDeleted],
        ["Balance changes deleted", summary.balanceChangesDeleted],
        ["Daily bonuses deleted", summary.dailyBonusesDeleted],
        ["Fish sessions deleted", summary.fishSessionsDeleted],
        ...(all ? ([["Jackpot hits deleted", summary.jackpotHitsDeleted]] as [string, number][]) : []),
        ["Player rewards deleted", summary.playerRewardsDeleted],
        ["Forced outcomes deleted", summary.forcedOutcomesDeleted],
        ["Withdrawal requests deleted", summary.withdrawalsDeleted ?? 0],
      ];
      onDone?.();
      await Swal.fire({
        title: all ? "All data reset to 0" : `Data of ${esc(label)} reset to 0`,
        icon: "success",
        html: `<table style="margin:0 auto;font-size:14px;text-align:left">${rows
          .map(([k, v]) => `<tr><td style="padding:2px 14px 2px 0">${k}</td><td style="text-align:right"><b>${formatCount(v)}</b></td></tr>`)
          .join("")}</table>`,
        confirmButtonColor: "#6366f1",
        background: "#ffffff",
        color: "#1e293b",
      });
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? "The reset didn't run. Please try again.";
      await Swal.fire({ title: "Not reset", text: message, icon: "error", confirmButtonColor: "#6366f1", background: "#ffffff", color: "#1e293b" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-8 rounded-xl border border-rose-200 bg-rose-50/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <AlertTriangle size={20} className="mt-0.5 flex-shrink-0 text-rose-600" />
          <div>
            <h2 className="text-sm font-semibold text-rose-800">Danger zone — Reset data</h2>
            <p className="mt-1 max-w-2xl text-xs text-rose-700/90">
              Sets balances to 0 and deletes spin, balance, daily bonus, fish and reward history — for everyone, or for one vendor
              only (its players, its own balance and its Game Hold pools). Every account is kept. This cannot be undone — make a
              database backup first.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-medium text-rose-800">
            Reset data for
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              disabled={busy}
              className="rounded-lg border border-rose-200 bg-white px-2 py-2 text-sm text-slate-800 focus:border-rose-400 focus:outline-none"
            >
              <option value="all">All vendors (everything)</option>
              {vendors.map((v) => (
                <option key={v._id} value={v._id}>
                  {v.username}
                  {v.deletedAt ? " (deleted)" : v.disabled ? " (disabled)" : ""}
                </option>
              ))}
              <option value="none">Players without a vendor</option>
            </select>
          </label>
          <button
            type="button"
            onClick={start}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-500 disabled:cursor-wait disabled:opacity-60"
          >
            <RotateCcw size={16} className={busy ? "animate-spin" : ""} />
            {busy ? "Resetting…" : all ? "Reset all data" : vendor ? `Reset ${vendor.username}` : "Reset these players"}
          </button>
        </div>
      </div>
    </section>
  );
}
