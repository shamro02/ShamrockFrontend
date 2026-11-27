import { useState } from "react";
import Swal from "sweetalert2";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { adminApi } from "./adminApi";
import { formatCount } from "./format";

/**
 * Super Admin → Overview → "Danger zone": Reset all data. Sets every balance to 0 and deletes all
 * spin / balance / daily bonus / fish / jackpot / reward / forced-outcome history — every account
 * (Super Admin, Vendors, players) is kept. Can't be undone: it asks for "RESET" and the admin's
 * password (the server checks both again).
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

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function ResetDataPanel({ onDone }: { onDone?: () => void }) {
  const [busy, setBusy] = useState(false);

  const start = async () => {
    // 1. what will be erased
    const warn = await Swal.fire({
      title: "Reset all data?",
      icon: "warning",
      html: `<div style="text-align:left;font-size:14px;line-height:1.5">
        <p style="margin:0 0 6px"><b>This permanently erases:</b></p>
        <ul style="margin:0 0 10px 18px;padding:0;list-style:disc">${ERASED.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>
        <p style="margin:0 0 6px"><b>Kept:</b> ${esc(KEPT)}</p>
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
      confirmButtonText: "Reset everything to 0",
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
      const { summary } = await adminApi.resetAllData(confirm.value);
      const rows: [string, number][] = [
        ["Balances set to 0", summary.balancesReset],
        ["Spins deleted", summary.spinsDeleted],
        ["Balance changes deleted", summary.balanceChangesDeleted],
        ["Daily bonuses deleted", summary.dailyBonusesDeleted],
        ["Fish sessions deleted", summary.fishSessionsDeleted],
        ["Jackpot hits deleted", summary.jackpotHitsDeleted],
        ["Player rewards deleted", summary.playerRewardsDeleted],
        ["Forced outcomes deleted", summary.forcedOutcomesDeleted],
        ["Withdrawal requests deleted", summary.withdrawalsDeleted ?? 0],
      ];
      onDone?.();
      await Swal.fire({
        title: "All data reset to 0",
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
            <h2 className="text-sm font-semibold text-rose-800">Danger zone — Reset all data</h2>
            <p className="mt-1 max-w-2xl text-xs text-rose-700/90">
              Sets every balance to 0 and deletes all spin, balance, daily bonus, fish, jackpot and reward history. Every account is
              kept. This cannot be undone — make a database backup first.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={start}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-rose-500 disabled:cursor-wait disabled:opacity-60"
        >
          <RotateCcw size={16} className={busy ? "animate-spin" : ""} />
          {busy ? "Resetting…" : "Reset all data"}
        </button>
      </div>
    </section>
  );
}
