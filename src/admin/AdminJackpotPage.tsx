import { useCallback, useEffect, useState } from "react";
import { Trophy, Save, CalendarClock, X, Zap, Search, RotateCcw, Info, Percent, Coins, Users, Settings2, ScrollText, Check, Shuffle, UserCheck, type LucideIcon } from "lucide-react";
import { Modal } from "./accountUi";
import { CARD, GRAY_HEAD, GRAY_ICON, KPI_ACCENTS, SkelBlock } from "./tableUi";
import {
  adminApi,
  AdminUser,
  JackpotHistoryEntry,
  JackpotOverview,
  JackpotSettings,
  JackpotTierKey,
  JackpotTierOverview,
} from "./adminApi";
import { formatBalance, formatDateTime } from "./format";
import { slotGames } from "../games/registry";

const REFRESH_MS = 5000;
const LOCK_BEFORE_MS = 2 * 60_000;

const TIER_ACCENT: Record<JackpotTierKey, string> = {
  jackpot: "bg-rose-500",
  major: "bg-purple-500",
  minor: "bg-blue-500",
  mini: "bg-emerald-500",
};
/** Each tier's colour band and progress bar. */
const TIER_GRAD: Record<JackpotTierKey, string> = {
  jackpot: "from-rose-500 to-orange-500",
  major: "from-purple-500 to-fuchsia-500",
  minor: "from-blue-500 to-sky-500",
  mini: "from-emerald-500 to-teal-500",
};

function apiError(err: unknown, fallback: string): string {
  return (err as { response?: { data?: { error?: string } } })?.response?.data?.error ?? fallback;
}

/** Date → the "YYYY-MM-DDTHH:mm" local-time string a datetime-local input expects. */
function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatMinutes(minutes: number): string {
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${hours.toFixed(1)} h`;
  return `${(hours / 24).toFixed(1)} days`;
}

const gameNameFor = (slug: string) => slotGames.find((g) => g.slug === slug)?.name ?? slug;
/** The jackpot is for the slot games only — Keno can't be a pool game (backEnd services/jackpot.ts NON_SLOT_GAMES). */
const POOL_GAME_OPTIONS = slotGames.filter((g) => g.category !== "keno");

export function AdminJackpotPage() {
  const [overview, setOverview] = useState<JackpotOverview | null>(null);
  const [history, setHistory] = useState<JackpotHistoryEntry[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [settings, setSettings] = useState<JackpotSettings | null>(null);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const load = useCallback(async () => {
    const [o, h] = await Promise.all([adminApi.getJackpotOverview(), adminApi.listJackpotHistory()]);
    setOverview(o);
    setHistory(h);
    return o;
  }, []);

  useEffect(() => {
    adminApi.listUsers("active").then(setUsers);
    load().then((o) => setSettings(o.settings));
    const id = window.setInterval(() => void load().catch(() => {}), REFRESH_MS);
    return () => window.clearInterval(id);
  }, [load]);

  const editSettings = (patch: Partial<JackpotSettings>) => {
    setSettings((s) => (s ? { ...s, ...patch } : s));
    setSettingsDirty(true);
    setSettingsMessage(null);
  };

  const saveSettings = async () => {
    if (!settings) return;
    const sharesSum = Object.values(settings.shares ?? {}).reduce((a, b) => a + (Number(b) || 0), 0);
    if (settings.shares && Math.abs(sharesSum - 100) > 0.01) {
      setSettingsMessage(`The tiers' shares must add up to 100% (now ${Math.round(sharesSum * 100) / 100}%)`);
      return;
    }
    setSavingSettings(true);
    try {
      await adminApi.updateJackpotSettings(settings);
      setSettingsDirty(false);
      setSettingsMessage("Saved");
      await load();
    } catch (err) {
      setSettingsMessage(apiError(err, "Save failed"));
    } finally {
      setSavingSettings(false);
    }
  };

  const togglePoolGame = (slug: string) => {
    if (!settings) return;
    const poolGames = settings.poolGames.includes(slug)
      ? settings.poolGames.filter((g) => g !== slug)
      : [...settings.poolGames, slug];
    editSettings({ poolGames });
  };

  if (!overview || !settings) {
    // first load: the same blocks, grey
    return (
      <div aria-hidden>
        <div className="mb-3 flex items-center justify-between gap-2">
          <SkelBlock className="h-10 w-72" />
          <SkelBlock className="h-10 w-24" />
        </div>
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
          {[0, 1, 2].map((i) => (
            <SkelBlock key={i} className="h-[78px]" />
          ))}
        </div>
        <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <SkelBlock key={i} className="h-[420px] rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const fillingTiers = overview.tiers.filter((t) => t.fillPercent < 100).length;
  const shares = settings.shares ?? { jackpot: 25, major: 25, minor: 25, mini: 25 };
  const sharesSum = Math.round(Object.values(shares).reduce((a, b) => a + (Number(b) || 0), 0) * 100) / 100;
  const sharesOk = Math.abs(sharesSum - 100) <= 0.01;
  const c = settings.baseContributionPercent;
  const NUM = "h-10 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-sm font-semibold tabular-nums text-slate-900 shadow-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20";
  const td = "whitespace-nowrap px-3 py-1.5";
  const head = ["Tier", "Winner", "Game", "Amount", "Chosen by", "Trigger", "Result", "Scheduled", "Paid"];

  return (
    <div>
      {/* the clock (to schedule hits against) and the help */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <NowClock />
        <button
          type="button"
          onClick={() => setShowInfo(true)}
          className="flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-4 text-sm font-semibold text-white shadow-sm hover:brightness-110"
        >
          <Info size={17} /> Info
        </button>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
        <StatCard
          icon={Percent}
          accent="indigo"
          label="Contribution right now"
          value={`${overview.contributionPercent.toFixed(2)}%`}
          note={
            fillingTiers === 0
              ? "Every tier is at its max — nothing is taken from bets"
              : `Split between ${fillingTiers} filling tier${fillingTiers === 1 ? "" : "s"}`
          }
        />
        <StatCard icon={Coins} accent="amber" label="Pool-game bets per minute" value={formatBalance(overview.wagerPerMinute)} note="Average over the last hour" />
        <StatCard
          icon={Users}
          accent="emerald"
          label="Playing pool games now"
          value={String(overview.poolPlayers.length)}
          note={overview.poolPlayers.map((p) => p.username).slice(0, 5).join(", ") || "Nobody right now"}
        />
      </div>

      <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-4">
        {overview.tiers.map((tier) => (
          <TierCard key={tier.key} tier={tier} users={users} onChanged={() => void load()} />
        ))}
      </div>

      {/* Settings */}
      <section className={`mb-3 overflow-hidden ${CARD}`}>
        <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <Settings2 className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Jackpot settings</h2>
            {settingsDirty && <span className="flex-shrink-0 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-xs font-semibold text-amber-200">Unsaved changes</span>}
          </div>
        </div>

        <div className="grid gap-4 px-3 py-4 sm:px-4 xl:grid-cols-2">
          {/* the max of each tier, and the contribution */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <h3 className="text-sm font-bold text-slate-900">Tier max amounts</h3>
            <p className="mb-2.5 text-xs text-slate-500">How big each tier can grow, and how much of every pool-game bet goes in.</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {overview.tiers.map((t) => (
                <label key={t.key} className="min-w-0">
                  <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <span className={`h-2 w-2 rounded-full ${TIER_ACCENT[t.key]}`} />
                    {t.label} max
                  </span>
                  <input
                    type="number"
                    min={0.01}
                    step={0.01}
                    value={settings.amounts[t.key]}
                    onChange={(e) => editSettings({ amounts: { ...settings.amounts, [t.key]: Number(e.target.value) } })}
                    className={NUM}
                  />
                </label>
              ))}
              <label className="col-span-2 min-w-0 sm:col-span-1">
                <span className="mb-1 block text-xs font-semibold text-slate-700">Contribution %</span>
                <input type="number" min={0} max={50} step={0.1} value={settings.baseContributionPercent} onChange={(e) => editSettings({ baseContributionPercent: Number(e.target.value) })} className={NUM} />
              </label>
            </div>
          </div>

          {/* how the contribution is split */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Split between the tiers</h3>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${sharesOk ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
                Total {sharesSum}% {sharesOk ? "✓" : "· must be 100%"}
              </span>
            </div>
            <p className="mb-2.5 text-xs text-slate-500">A full tier's share goes to the tiers still filling, in these same proportions.</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {overview.tiers.map((t) => (
                <label key={t.key} className="min-w-0">
                  <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <span className={`h-2 w-2 rounded-full ${TIER_ACCENT[t.key]}`} />
                    {t.label} share %
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={0.1}
                    value={shares[t.key] ?? 25}
                    onChange={(e) => editSettings({ shares: { ...shares, [t.key]: Number(e.target.value) } })}
                    className={NUM}
                  />
                </label>
              ))}
            </div>
            {/* the split as one bar */}
            <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-full bg-slate-200">
              {overview.tiers.map((t) => (
                <div key={t.key} className={TIER_ACCENT[t.key]} style={{ width: `${sharesSum > 0 ? ((Number(shares[t.key]) || 0) / Math.max(sharesSum, 100)) * 100 : 0}%` }} title={`${t.label} ${shares[t.key]}%`} />
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              Of every $100 bet ({c}% = ${c.toFixed(2)}): {overview.tiers.map((t) => `${t.label} $${((c * (Number(shares[t.key]) || 0)) / 100).toFixed(2)}`).join(" · ")}
            </p>
          </div>

          {/* the pool games */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 xl:col-span-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Pool games</h3>
              <span className="text-xs font-semibold text-slate-500">
                {settings.poolGames.length} of {POOL_GAME_OPTIONS.length} on
              </span>
            </div>
            <p className="mb-2.5 text-xs text-slate-500">Bets in these slot games fill the jackpot, and only their players can win it. Click a game to turn it on or off.</p>
            <div className="flex flex-wrap gap-1.5">
              {POOL_GAME_OPTIONS.map((g) => {
                const on = settings.poolGames.includes(g.slug);
                return (
                  <button
                    key={g.slug}
                    type="button"
                    onClick={() => togglePoolGame(g.slug)}
                    aria-pressed={on}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      on ? "border-transparent bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "border-slate-300 bg-white text-slate-600 hover:border-slate-400"
                    }`}
                  >
                    {on && <Check size={12} />}
                    {g.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/70 px-3 py-3 sm:px-4">
          {settingsMessage && <span className={`text-sm font-medium ${settingsMessage === "Saved" ? "text-emerald-700" : "text-rose-600"}`}>{settingsMessage}</span>}
          <button
            type="button"
            onClick={saveSettings}
            disabled={!settingsDirty || savingSettings}
            className="flex h-10 items-center gap-2 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-5 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
          >
            <Save size={16} />
            {savingSettings ? "Saving..." : "Save settings"}
          </button>
        </div>
      </section>

      {/* Payout report */}
      <section className={`overflow-hidden ${CARD}`}>
        <div className={`flex items-center justify-between gap-3 px-3 py-2.5 sm:min-h-[52px] sm:px-4 sm:py-2 ${GRAY_HEAD}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${GRAY_ICON}`}>
              <ScrollText className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
            </span>
            <h2 className="truncate text-base font-bold text-white sm:text-lg">Payout report</h2>
            <span className="flex-shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-medium text-slate-200 ring-1 ring-white/10">{history.length}</span>
          </div>
        </div>
        <div className="max-h-[70vh] overflow-auto overscroll-contain">
          <table className="w-full min-w-[1000px] border-separate border-spacing-0 text-left text-sm">
            <thead className="text-xs font-semibold uppercase tracking-wide text-slate-600 sm:text-[13px]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:whitespace-nowrap [&>th]:bg-slate-100 [&>th]:px-3 [&>th]:py-2 [&>th]:shadow-[inset_0_-1px_0_#e2e8f0]">
                {head.map((h, i) => (
                  <th key={h} className={i === 0 ? "!pl-4" : i === head.length - 1 ? "!pr-4" : ""}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr>td]:border-slate-200/80 [&>tr:not(:first-child)>td]:border-t">
              {history.map((h, i) => (
                <tr key={h._id} className={`align-top transition-colors hover:bg-sky-50/60 ${i % 2 ? "bg-slate-50/80" : "bg-white"}`}>
                  <td className={`${td} pl-4`}>
                    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold uppercase text-white ${TIER_ACCENT[h.tier as JackpotTierKey] ?? "bg-slate-400"}`}>
                      <Trophy size={12} />
                      {h.label}
                    </span>
                  </td>
                  <td className={`${td} font-semibold text-slate-900`}>{h.username ?? h.userId}</td>
                  <td className={`${td} text-slate-700`}>{h.gameId ? gameNameFor(h.gameId) : "—"}</td>
                  <td className={`${td} font-bold tabular-nums text-emerald-700`}>
                    {formatBalance(h.amount)}
                    {(h.seedAmount ?? 0) > 0 && (
                      <div className="text-xs font-normal text-slate-500">
                        {formatBalance(Math.max(h.amount - (h.seedAmount ?? 0), 0))} bets + {formatBalance(h.seedAmount ?? 0)} seed
                      </div>
                    )}
                  </td>
                  <td className={`${td} text-slate-700`}>{h.winnerMode === "random" ? "Random" : "Admin"}</td>
                  <td className={`${td} text-slate-700`}>{h.trigger === "auto" ? "Auto (full)" : "Date"}</td>
                  <td className={td}>
                    <PayoutResult entry={h} onRetried={() => void load()} />
                  </td>
                  <td className={`${td} text-[13px] tabular-nums text-slate-600`}>{formatDateTime(h.scheduledAt)}</td>
                  <td className={`${td} pr-4 text-[13px] tabular-nums text-slate-600`}>{h.paidAt ? formatDateTime(h.paidAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {history.length === 0 && (
            <div className="flex flex-col items-center gap-1.5 bg-white px-3 py-10 text-center">
              <Trophy className="h-10 w-10 text-amber-500" strokeWidth={1.8} />
              <p className="text-lg font-bold text-slate-900">No payouts yet</p>
              <p className="text-sm text-slate-500">Every jackpot hit shows up here, with its winner and how it was paid.</p>
            </div>
          )}
        </div>
      </section>

      {showInfo && (
        <Modal
          title="How the jackpot works"
          subtitle="Four tiers shared by the pool games."
          wide
          onClose={() => setShowInfo(false)}
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                className="h-10 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-5 text-sm font-semibold text-white shadow-sm hover:brightness-110"
              >
                Got it
              </button>
            </div>
          }
        >
          <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
            <li>Four jackpot tiers (Jackpot, Major, Minor, Mini) are shared by the pool games.</li>
            <li>Every pool-game bet fills them up to each tier's max, split by the tiers' shares. A full tier's share goes to the others.</li>
            <li>
              A tier hits on its <b>date</b> (schedule it on the tier's card), or in <b>Auto</b> mode as soon as it's full. The winner gets whatever it has collected.
            </li>
            <li>The winner is a random player playing a pool game, or a player you pick. It locks 2 minutes before a date hit.</li>
            <li>If a payout fails, the tier keeps its money until the winner is paid — use Retry.</li>
          </ul>
        </Modal>
      )}
    </div>
  );
}

/** Outcome of a hit's payout for the report: Paid, Failed (with the reason and a Retry button),
 * or Retrying (waiting for the winner's next spin). Hover shows every try. */
function PayoutResult({ entry, onRetried }: { entry: JackpotHistoryEntry; onRetried: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastFailure = entry.attempts.filter((a) => !a.ok).slice(-1)[0];
  const tries = entry.attempts
    .map((a) => `${formatDateTime(a.at)} — ${a.ok ? `paid ${formatBalance(a.amount ?? 0)}` : `failed: ${a.reason ?? "unknown"}`}`)
    .join("\n");

  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.retryJackpotHit(entry._id);
      onRetried();
    } catch (err) {
      setError(apiError(err, "Could not retry"));
    } finally {
      setBusy(false);
    }
  };

  if (entry.result === "paid") {
    return (
      <span title={tries} className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
        Success{entry.attempts.length > 1 ? ` (try ${entry.attempts.length})` : ""}
      </span>
    );
  }
  if (entry.result === "retrying") {
    return (
      <span title={tries} className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
        Retrying — waiting for the winner to spin
      </span>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1" title={tries}>
      <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-700">Failed</span>
      {lastFailure?.reason && <span className="max-w-[220px] text-xs text-rose-600">{lastFailure.reason}</span>}
      <button
        onClick={() => void retry()}
        disabled={busy}
        className="flex items-center gap-1 rounded-md bg-rose-500 px-2 py-0.5 text-xs font-medium text-white hover:bg-rose-400 disabled:opacity-50"
      >
        <RotateCcw size={12} />
        Retry
      </button>
      {error && <span className="text-xs text-rose-600">{error}</span>}
    </div>
  );
}

function StatCard({ icon: Icon, accent, label, value, note }: { icon: LucideIcon; accent: keyof typeof KPI_ACCENTS; label: string; value: string; note?: string }) {
  const a = KPI_ACCENTS[accent];
  return (
    <div className={`flex min-w-0 items-center gap-3 border-l-4 px-3 py-2.5 sm:px-4 ${CARD} ${a.edge}`}>
      <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow-md ${a.icon}`}>
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <div className="truncate text-xl font-extrabold leading-tight tracking-tight text-slate-900">{value}</div>
        <div className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
        {note && (
          <div title={note} className="truncate text-xs text-slate-500">
            {note}
          </div>
        )}
      </div>
    </div>
  );
}

function hitStatusText(tier: JackpotTierOverview): { label: string; tone: string } {
  const hit = tier.hit;
  if (!hit) return tier.auto.enabled ? { label: "Auto — hits when full", tone: "bg-violet-500" } : { label: "Not scheduled", tone: "bg-slate-400" };
  if (hit.status === "scheduled") return { label: `Scheduled · ${fullDateTime(hit.scheduledAt)}`, tone: "bg-indigo-500" };
  if (hit.paymentFailed) return { label: "Payment failed", tone: "bg-rose-500" };
  const due = new Date(hit.scheduledAt).getTime() <= Date.now();
  if (!hit.userId) return { label: "Locked — waiting for a player", tone: "bg-amber-500" };
  if (!due) return { label: `Locked · hits ${fullDateTime(hit.scheduledAt)}`, tone: "bg-sky-600" };
  if ((tier.total ?? tier.balance) < tier.amount - 0.005) return { label: "Waiting for the tier to fill", tone: "bg-amber-500" };
  return { label: `Waiting for ${hit.username ?? "winner"} to play`, tone: "bg-amber-500" };
}

/** A hit's full date and time, e.g. "Sat, 29 Nov 2026, 3:00 PM". */
const fullDateTime = (at: string | number | Date) =>
  new Date(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
/** Just the time, e.g. "2:58 PM". */
const timeOnly = (at: string | number | Date) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** The current date and time, ticking every second — to schedule hits against. */
function NowClock({ compact = false }: { compact?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const date = new Date(now).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const time = new Date(now).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
  if (compact) {
    return (
      <span className="mt-1 block text-[11px] text-slate-500">
        Now: <b className="font-mono tabular-nums text-slate-700">{time}</b> · {date}
      </span>
    );
  }
  return (
    <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-300/80 bg-white px-3 text-sm text-slate-600 shadow-sm">
      <CalendarClock size={17} className="text-sky-600" />
      <span className="hidden sm:inline">Current time</span>
      <b className="font-mono tabular-nums text-slate-900">{time}</b>
      <span className="text-slate-500">· {date}</span>
    </div>
  );
}

/** Live time left until a date hit, ticking every second ("2d 03h 14m 05s"), with the full hit
 * date (year included) underneath. */
function HitCountdown({ at }: { at: string }) {
  const target = new Date(at).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const totalSeconds = Math.max(0, Math.floor((target - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return (
    <div className="mt-3 rounded-lg border border-indigo-200 bg-gradient-to-br from-indigo-50 to-sky-50 px-3 py-2">
      <div className="text-[11px] font-medium uppercase tracking-wide text-indigo-500">
        {totalSeconds > 0 ? "Hits in" : "Hit time reached"}
      </div>
      <div className="font-mono text-xl font-bold tabular-nums text-indigo-700">
        {days}d {pad(hours)}h {pad(minutes)}m {pad(seconds)}s
      </div>
      <div className="text-[11px] text-indigo-400">
        {fullDateTime(at)}
      </div>
    </div>
  );
}

/** Pick a player by typing their username or user ID. Read-only when `disabled`. */
function PlayerSearch({
  users,
  value,
  onChange,
  disabled,
}: {
  users: AdminUser[];
  value: string;
  onChange: (userId: string) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  if (value) {
    const selected = users.find((u) => u._id === value);
    return (
      <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm">
        <div className="min-w-0">
          <div className="truncate font-medium text-slate-800">{selected?.username ?? "Unknown player"}</div>
          <div className="truncate font-mono text-[11px] text-slate-400">{value}</div>
        </div>
        {!disabled && (
          <button onClick={() => onChange("")} className="text-slate-400 hover:text-rose-500" aria-label="Clear player">
            <X size={16} />
          </button>
        )}
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  // every player on a click; typing narrows the list (names starting with the letters first)
  const matches = (
    q
      ? users.filter((u) => u.username.toLowerCase().includes(q) || u._id.toLowerCase().startsWith(q) || (u.fullName ?? "").toLowerCase().includes(q))
      : [...users]
  )
    .sort((a, b) => (q ? Number(!a.username.toLowerCase().startsWith(q)) - Number(!b.username.toLowerCase().startsWith(q)) : 0) || a.username.localeCompare(b.username))
    .slice(0, 200);
  const pick = (u: AdminUser) => {
    onChange(u._id);
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="relative">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        value={query}
        disabled={disabled}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => {
          setOpen(true);
          setActive(-1);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            if (matches.length) setActive((a) => (e.key === "ArrowDown" ? (a + 1) % matches.length : a <= 0 ? matches.length - 1 : a - 1));
          } else if (e.key === "Enter" && open && matches[active]) {
            e.preventDefault();
            pick(matches[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
        role="combobox"
        aria-expanded={open}
        aria-label="Pick the winner"
        autoComplete="off"
        placeholder="Username or user ID"
        className="h-10 w-full rounded-lg border border-slate-300/80 bg-white pl-8 pr-3 text-sm text-slate-800 shadow-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-100"
      />
      {open && !disabled && (
        <div role="listbox" className="absolute z-30 mt-1.5 max-h-64 w-full min-w-[14rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10">
          {matches.map((u, i) => (
            <button
              key={u._id}
              type="button"
              role="option"
              aria-selected={i === active}
              // onMouseDown so the pick lands before the input's blur closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(u);
              }}
              onMouseEnter={() => setActive(i)}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left ${i === active ? "bg-sky-50" : ""}`}
            >
              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-500 text-[10px] font-bold uppercase text-white">
                {u.username.slice(0, 2)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-slate-800">{u.username}</span>
                <span className="block truncate text-[11px] text-slate-400">{u.fullName ?? u._id}</span>
              </span>
            </button>
          ))}
          {matches.length === 0 && <div className="px-3 py-2 text-sm text-slate-500">{users.length ? "No matching player" : "No players yet"}</div>}
        </div>
      )}
    </div>
  );
}

function TierCard({
  tier,
  users,
  onChanged,
}: {
  tier: JackpotTierOverview;
  users: AdminUser[];
  onChanged: () => void;
}) {
  const hit = tier.hit;
  const autoOn = tier.auto.enabled;
  const locked = hit?.status === "locked";
  const dateEditable = !hit || (hit.status === "scheduled" && new Date(hit.scheduledAt).getTime() - Date.now() > LOCK_BEFORE_MS);
  const status = hitStatusText(tier);

  const [when, setWhen] = useState("");
  const [winnerMode, setWinnerMode] = useState<"random" | "player">("random");
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load the form from the server whenever the hit or the Auto setting changes there: in Auto mode
  // it edits the next round's winner, otherwise the date hit.
  useEffect(() => {
    setWhen(hit && hit.trigger === "date" ? toLocalInput(new Date(hit.scheduledAt)) : "");
    const pick = autoOn ? tier.auto.userId : hit?.winnerMode === "player" ? hit.userId : null;
    setWinnerMode(pick ? "player" : "random");
    setUserId(pick ?? "");
    setError(null);
  }, [hit?._id, autoOn, tier.auto.userId]);

  const run = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(apiError(err, fallback));
    } finally {
      setBusy(false);
    }
  };

  const pickedUser = winnerMode === "player" ? userId || null : null;

  const toggleAuto = () => {
    if (!autoOn && hit?.status === "scheduled" && !window.confirm("Turning Auto on cancels the scheduled date hit. Continue?")) return;
    void run(() => adminApi.updateJackpotAuto(tier.key, { enabled: !autoOn, userId: autoOn ? null : pickedUser }), "Could not change Auto");
  };

  const saveAutoWinner = () => {
    if (winnerMode === "player" && !userId) {
      setError("Select the winning player");
      return;
    }
    void run(() => adminApi.updateJackpotAuto(tier.key, { enabled: true, userId: pickedUser }), "Could not save");
  };

  const submitDate = () => {
    if (!when) {
      setError("Pick a date and time");
      return;
    }
    const scheduledAt = new Date(when);
    if (scheduledAt.getTime() - Date.now() <= LOCK_BEFORE_MS) {
      setError("Pick a time more than 2 minutes from now");
      return;
    }
    if (winnerMode === "player" && !userId) {
      setError("Select the winning player");
      return;
    }
    const payload = { scheduledAt: scheduledAt.toISOString(), winnerMode, userId: pickedUser };
    void run(
      () => (hit ? adminApi.updateJackpotHit(hit._id, payload) : adminApi.createJackpotHit({ tier: tier.key, ...payload })),
      "Could not save"
    );
  };

  const cancel = () => {
    if (hit) void run(() => adminApi.cancelJackpotHit(hit._id), "Could not cancel");
  };

  const eta =
    tier.fillPercent >= 100
      ? "At max — its share now goes to the other tiers"
      : tier.minutesToFull === null
        ? "No bets coming in yet"
        : `~${formatMinutes(tier.minutesToFull)} to max`;
  const lateWarning =
    hit?.trigger === "date" &&
    tier.fillPercent < 100 &&
    (tier.minutesToFull === null || Date.now() + tier.minutesToFull * 60_000 > new Date(hit.scheduledAt).getTime());
  // The form is hidden while a round is locked (its winner is final) or a date hit is about to lock.
  const showForm = !locked && (autoOn || dateEditable);

  return (
    <div className={`flex min-w-0 flex-col ${CARD}`}>
      <div className={`rounded-t-[inherit] bg-gradient-to-r px-4 pb-3 pt-3 text-white ${TIER_GRAD[tier.key]}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-white/20 ring-1 ring-white/30">
              <Trophy size={17} />
            </span>
            <span className="truncate text-lg font-extrabold tracking-tight">{tier.label}</span>
          </div>
          <span className="flex items-center gap-1 rounded-full bg-black/15 px-2 py-0.5 text-[11px] font-semibold ring-1 ring-white/25">
            {autoOn && <Zap size={11} />}
            {autoOn ? "Auto" : hit ? "Scheduled" : "Manual"}
          </span>
        </div>
        <div className="mt-2 text-3xl font-extrabold tabular-nums tracking-tight">{formatBalance(tier.balance)}</div>
        <div className="text-xs text-white/85">collected from bets · max {formatBalance(tier.amount)}</div>
      </div>

      <div className="flex flex-1 flex-col p-4">
      <span className={`w-fit rounded-md px-2 py-0.5 text-xs font-semibold text-white ${status.tone}`}>{status.label}</span>
      {(tier.seed ?? 0) > 0 && (
        <div className="mt-0.5 text-xs text-slate-500">
          + {formatBalance(tier.seed)} house seed · the winner gets <b className="text-slate-700">{formatBalance(tier.total)}</b>
        </div>
      )}

      <div className="mt-3">
        <div className="flex justify-between text-xs font-medium text-slate-600">
          <span>Filled toward max</span>
          <span className="font-semibold text-slate-700">{tier.fillPercent.toFixed(1)}%</span>
        </div>
        <div className="mt-1 h-3 overflow-hidden rounded-full bg-slate-200">
          <div className={`h-full rounded-full bg-gradient-to-r ${TIER_GRAD[tier.key]} transition-all`} style={{ width: `${tier.fillPercent}%` }} />
        </div>
        <div className={`mt-1 text-xs ${lateWarning ? "font-medium text-amber-600" : "text-slate-500"}`}>
          {eta}
          {lateWarning && " — won't be full by the hit time; it hits once bets have filled it"}
        </div>
      </div>

      {/* Countdown only for tiers with a date hit (Auto tiers hit when full, so there's no time). */}
      {hit?.trigger === "date" && <HitCountdown at={hit.scheduledAt} />}

      <div className={`mt-4 flex items-center justify-between rounded-lg border px-3 py-2 ${autoOn ? "border-violet-200 bg-violet-50" : "border-slate-200 bg-slate-50/70"}`}>
        <div>
          <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
            <Zap size={14} className={autoOn ? "text-violet-500" : "text-slate-400"} />
            Auto
          </div>
          <div className="text-[11px] text-slate-500">Hit every time it's full, until turned off</div>
        </div>
        <button
          role="switch"
          aria-checked={autoOn}
          aria-label={`Auto mode for ${tier.label}`}
          onClick={toggleAuto}
          disabled={busy}
          className={`relative h-6 w-11 flex-shrink-0 rounded-full transition-colors disabled:opacity-50 ${autoOn ? "bg-violet-500" : "bg-slate-300"}`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${autoOn ? "left-[22px]" : "left-0.5"}`}
          />
        </button>
      </div>

      {hit && !showForm && (
        <div className="mt-4 space-y-1 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          <div>
            <span className="text-slate-400">{hit.trigger === "auto" ? "Hit when full at:" : "Hits at:"}</span>{" "}
            <span className="font-medium text-slate-700">{fullDateTime(hit.scheduledAt)}</span>
            {hit.trigger === "date" && hit.status === "scheduled" && (
              <span className="text-xs text-slate-400"> · locks at {timeOnly(new Date(hit.scheduledAt).getTime() - LOCK_BEFORE_MS)}</span>
            )}
          </div>
          <div className="text-slate-400">Winner{locked ? " (locked)" : ""}:</div>
          {hit.userId ? (
            <PlayerSearch users={users} value={hit.userId} onChange={() => {}} disabled />
          ) : (
            <div>Random — the first player to open a pool game</div>
          )}
          {hit.paymentFailed && (
            <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50 p-2 text-xs text-rose-700">
              <div className="font-medium">Payout failed{hit.lastError ? `: ${hit.lastError}` : ""}</div>
              <div className="mt-0.5 text-rose-500">The tier keeps its {formatBalance(tier.total ?? tier.balance)} until the winner is paid.</div>
              <button
                onClick={() => void run(() => adminApi.retryJackpotHit(hit._id), "Could not retry")}
                disabled={busy}
                className="mt-2 flex items-center gap-1 rounded-md bg-rose-500 px-2.5 py-1 font-medium text-white hover:bg-rose-400 disabled:opacity-50"
              >
                <RotateCcw size={13} />
                Retry payout
              </button>
            </div>
          )}
          {locked && autoOn && <div className="pt-1 text-xs text-slate-400">The next round's winner can be picked once this one is paid.</div>}
        </div>
      )}

      {showForm && (
        <div className="mt-4 space-y-2">
          <label className="block text-xs font-semibold text-slate-700">
            Hit date & time
            {!autoOn && <NowClock compact />}
            <input
              type="datetime-local"
              value={autoOn ? "" : when}
              disabled={autoOn}
              min={toLocalInput(new Date(Date.now() + 3 * 60_000))}
              onChange={(e) => setWhen(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300/80 bg-white px-3 text-sm text-slate-800 shadow-sm outline-none [color-scheme:light] focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 disabled:bg-slate-100 disabled:text-slate-400"
            />
            {autoOn && <span className="mt-1 block text-[11px] text-violet-500">Auto is on — it hits as soon as the tier is full</span>}
            {!autoOn && when && !Number.isNaN(new Date(when).getTime()) && (
              <span className="mt-1 block text-[11px] text-indigo-600">
                Hits on <b>{fullDateTime(when)}</b> · winner locked at {timeOnly(new Date(when).getTime() - LOCK_BEFORE_MS)}
              </span>
            )}
          </label>
          <div className="flex h-10 gap-1 rounded-lg border border-slate-300/80 bg-white p-1 text-sm shadow-sm" role="tablist" aria-label="Winner">
            {(["random", "player"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={winnerMode === mode}
                onClick={() => setWinnerMode(mode)}
                className={`flex min-w-0 flex-1 basis-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-1.5 text-[13px] font-semibold leading-none transition sm:text-sm ${
                  winnerMode === mode ? "bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {mode === "random" ? <Shuffle size={14} className="flex-shrink-0" /> : <UserCheck size={14} className="flex-shrink-0" />}
                <span className="truncate">{mode === "random" ? "Random" : "Pick player"}</span>
              </button>
            ))}
          </div>
          {winnerMode === "player" && <PlayerSearch users={users} value={userId} onChange={setUserId} />}
          <div className="flex gap-2">
            <button
              onClick={autoOn ? saveAutoWinner : submitDate}
              disabled={busy}
              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-indigo-500 px-3 text-sm font-semibold text-white shadow-sm hover:brightness-110 disabled:opacity-50"
            >
              {autoOn ? <Zap size={16} /> : <CalendarClock size={16} />}
              {autoOn ? "Save winner" : hit ? "Update hit" : "Schedule hit"}
            </button>
            {!autoOn && hit && (
              <button
                onClick={cancel}
                disabled={busy}
                className="flex h-10 items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 text-sm font-semibold text-rose-600 shadow-sm hover:bg-rose-50 disabled:opacity-50"
              >
                <X size={16} />
                Cancel
              </button>
            )}
          </div>
          {autoOn && (
            <div className="text-xs text-slate-400">
              {tier.auto.userId
                ? `Next round goes to ${tier.auto.username ?? tier.auto.userId}; after that it's random again`
                : "Next round goes to a random player playing a pool game"}
            </div>
          )}
          {!autoOn && hit && <div className="text-xs text-slate-400">Now set to {fullDateTime(hit.scheduledAt)} · locks 2 minutes before</div>}
        </div>
      )}
      {error && <div className="mt-2 rounded-md bg-rose-50 px-2 py-1 text-xs font-medium text-rose-600">{error}</div>}
      </div>
    </div>
  );
}
