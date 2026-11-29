import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Trophy, X } from "lucide-react";
import { apiClient } from "../api/client";

/**
 * Home page → trophy: the Leaderboard. Ranks only the players of the player's OWN Vendor (the server
 * decides — every Vendor is separate).
 *
 * Tabs: Weekly · Monthly · All-time — Rank Points (RP) earned by playing (backEnd services/rankPoints:
 * $ wagered, big multipliers, win tiers, active days, daily bonus) — and Biggest Wins (each player's
 * best single win). Every player carries a tier badge (Bronze → Diamond, from all-time RP).
 *
 * Same frame as the other home popups (navy, cyan glow, gold serif title, ✕ / Esc / tap outside),
 * scaled from its own width (`cqw`) and turned with the lobby on upright phones. The list is ALWAYS
 * exactly 5 rows tall (rows 6–10 scroll), so the popup never changes size. "Your rank" sits at the
 * bottom; Weekly / Monthly show when they reset.
 */

type Board = "weekly" | "monthly" | "alltime" | "bigwins";
type TierKey = "bronze" | "silver" | "gold" | "platinum" | "diamond";
interface Row {
  rank: number;
  username: string;
  value: number;
  tier: { key: TierKey; label: string };
  isMe: boolean;
}
interface Mine {
  rank: number;
  value: number;
  tier: { key: TierKey; label: string };
  toNext: number | null;
}
interface Data {
  board: Board;
  top: Row[];
  me: Mine | null;
  resetsAt: string | null;
}

const TABS: { id: Board; label: string; hint: string }[] = [
  { id: "weekly", label: "Weekly", hint: "Rank Points this week" },
  { id: "monthly", label: "Monthly", hint: "Rank Points this month" },
  { id: "alltime", label: "All-time", hint: "Rank Points of all time" },
  { id: "bigwins", label: "Biggest Wins", hint: "Biggest single win of all time" },
];

const SERIF = "[font-family:Ultra,Georgia,serif]";
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rp = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

/** row height + gap in cqw — the list shows exactly 5 rows */
const ROW_H = 7.4;
const GAP = 1.2;

const PODIUM = {
  1: { row: "from-[#f6b21f] via-[#d98a0c] to-[#8a4a06] border-[#ffe27a]", crown: "#ffd34d", crownDark: "#a8650a" },
  2: { row: "from-[#9fb4cf] via-[#6a7f9e] to-[#3a4a66] border-[#e2ecf8]", crown: "#e8eef6", crownDark: "#7d8aa0" },
  3: { row: "from-[#d68a52] via-[#a8582a] to-[#5e2c10] border-[#f6c8a0]", crown: "#f0a070", crownDark: "#8a4a20" },
} as const;

/** tier badge colours (Bronze → Diamond) */
const TIER_STYLE: Record<TierKey, string> = {
  bronze: "from-[#e0a070] to-[#8a4a20] text-[#2a1200] border-[#f6c8a0]",
  silver: "from-[#f2f5fa] to-[#8e99ab] text-[#1c2433] border-white",
  gold: "from-[#ffe27a] to-[#c98a12] text-[#3a2000] border-[#fff2b0]",
  platinum: "from-[#c8fbff] to-[#3aa8c8] text-[#032a36] border-[#e6fdff]",
  diamond: "from-[#e2c8ff] to-[#7a3cf0] text-white border-[#f0e4ff]",
};
const TIER_ICON: Record<TierKey, string> = { bronze: "🥉", silver: "🥈", gold: "🥇", platinum: "💠", diamond: "👑" };

function TierBadge({ tier, size = "sm" }: { tier: { key: TierKey; label: string }; size?: "sm" | "md" }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-[0.4cqw] rounded-full border bg-gradient-to-b font-black uppercase leading-none tracking-wide shadow-[0_0.2cqw_0_rgba(0,0,0,0.35)] ${TIER_STYLE[tier.key]} ${
        size === "md" ? "px-[1.2cqw] py-[0.5cqw] text-[max(10px,1.8cqw)]" : "px-[0.9cqw] py-[0.35cqw] text-[max(8px,1.45cqw)]"
      }`}
      title={`${tier.label} tier`}
    >
      <span aria-hidden>{TIER_ICON[tier.key]}</span>
      {tier.label}
    </span>
  );
}

function Crown({ rank }: { rank: 1 | 2 | 3 }) {
  const c = PODIUM[rank];
  return (
    <svg viewBox="0 0 48 40" className="h-full w-full [filter:drop-shadow(0_0.3cqw_0_rgba(0,0,0,0.45))]" aria-hidden>
      <path d="M4 14 L14 24 L24 6 L34 24 L44 14 L40 34 H8 Z" fill={c.crown} stroke={c.crownDark} strokeWidth="2.2" strokeLinejoin="round" />
      <rect x="8" y="31" width="32" height="6" rx="2" fill={c.crownDark} />
      <circle cx="4" cy="13" r="3" fill={c.crown} stroke={c.crownDark} strokeWidth="1.5" />
      <circle cx="24" cy="5" r="3.2" fill={c.crown} stroke={c.crownDark} strokeWidth="1.5" />
      <circle cx="44" cy="13" r="3" fill={c.crown} stroke={c.crownDark} strokeWidth="1.5" />
      <text x="24" y="29" textAnchor="middle" fontSize="13" fontWeight="900" fill={c.crownDark}>
        {rank}
      </text>
    </svg>
  );
}

function LeaderRow({ r, board }: { r: Row; board: Board }) {
  const podium = r.rank <= 3 ? PODIUM[r.rank as 1 | 2 | 3] : null;
  return (
    <li
      className={`flex shrink-0 items-center gap-[1.6cqw] rounded-[1.4cqw] border bg-gradient-to-r px-[1.8cqw] ${
        podium ? podium.row : "border-sky-400/35 from-[#1e3a8a] via-[#172e72] to-[#0f1f52]"
      } ${r.isMe ? "ring-[0.4cqw] ring-cyan-300 shadow-[0_0_1.6cqw_rgba(103,232,249,0.6)]" : "shadow-[inset_0_0.3cqw_0_rgba(255,255,255,0.15)]"}`}
      style={{ height: `${ROW_H}cqw` }}
    >
      <span className="flex h-[5.4cqw] w-[6.2cqw] shrink-0 items-center justify-center">
        {podium ? (
          <Crown rank={r.rank as 1 | 2 | 3} />
        ) : (
          <span className={`${SERIF} text-[max(14px,3cqw)] leading-none text-sky-100 [text-shadow:0_0.3cqw_0_rgba(0,0,0,0.5)]`}>{r.rank}</span>
        )}
      </span>
      <span
        className={`${SERIF} flex h-[5cqw] w-[5cqw] shrink-0 items-center justify-center rounded-full border-[0.3cqw] border-[#fcd34d] bg-gradient-to-b from-[#26408a] to-[#0a1436] text-[max(13px,2.6cqw)] leading-none text-[#fcd34d] shadow-[0_0_1cqw_rgba(252,211,77,0.4)]`}
        aria-hidden
      >
        {r.username.trim().charAt(0).toUpperCase() || "?"}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-[1cqw]">
        <span className="min-w-0 truncate text-[max(13px,2.6cqw)] font-bold text-white [text-shadow:0_0.25cqw_0_rgba(0,0,0,0.55)]">{r.username}</span>
        <TierBadge tier={r.tier} />
        {r.isMe && <span className="rounded-full bg-cyan-300 px-[1cqw] py-[0.2cqw] text-[max(9px,1.5cqw)] font-black uppercase text-[#0a1436]">You</span>}
      </span>
      <span className={`${SERIF} shrink-0 pl-[2cqw] text-right leading-none text-[#fde047] [text-shadow:0_0.3cqw_0_#7a3d00,0_0_1cqw_rgba(253,224,71,0.45)]`}>
        <span className="text-[max(14px,2.9cqw)]">{board === "bigwins" ? money(r.value) : rp(r.value)}</span>
        {board !== "bigwins" && <span className="ml-[0.6cqw] text-[max(9px,1.6cqw)] text-[#fde047]/80">RP</span>}
      </span>
    </li>
  );
}

/** "Resets in 3d 4h" / "5h 12m" */
function resetText(iso: string, now: number): string {
  const ms = Math.max(0, new Date(iso).getTime() - now);
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  return d > 0 ? `Resets in ${d}d ${h}h` : `Resets in ${h}h ${m % 60}m`;
}

export function LeaderboardModal({ onClose }: { onClose: () => void }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const pressStartedOutside = useRef(false);
  const [board, setBoard] = useState<Board>("weekly");
  const [cache, setCache] = useState<Partial<Record<Board, Data>>>({});
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const data = cache[board];

  useEffect(() => {
    if (cache[board]) return;
    let cancelled = false;
    setFailed(false);
    apiClient
      .get<Data>("/api/users/leaderboard", { params: { board }, timeout: 12000 })
      .then(({ data }) => {
        if (!cancelled) setCache((c) => ({ ...c, [board]: data }));
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [board, cache]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearInterval(t);
    };
  }, [onClose]);

  const outside = (target: EventTarget) => !frameRef.current?.contains(target as Node);
  const listHeight = `${ROW_H * 5 + GAP * 4}cqw`;
  const tab = TABS.find((t) => t.id === board)!;

  return createPortal(
    <div
      className="force-landscape-wrapper fixed inset-0 z-[10050] overflow-y-auto bg-[#02040d]/75 backdrop-blur-[3px] [container-type:size]"
      onPointerDown={(e) => {
        pressStartedOutside.current = outside(e.target);
      }}
      onClick={(e) => {
        if (pressStartedOutside.current && outside(e.target)) onClose();
      }}
    >
      <div className="flex min-h-full items-center justify-center p-3">
        <div className="w-[min(94cqw,max(300px,min(700px,calc((100cqh-24px)*1.2))))] [container-type:inline-size]">
          <div
            ref={frameRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="leaderboard-title"
            className="rounded-[3cqw] border-[max(2px,0.35cqw)] border-cyan-300/80 bg-gradient-to-b from-[#1d3170] via-[#13214d] to-[#0a1230] px-[1.4cqw] pb-[1.4cqw] shadow-[0_0_28px_rgba(34,211,238,0.45),inset_0_2px_0_rgba(255,255,255,0.18)]"
          >
            {/* ---- header ---- */}
            <div className="relative flex flex-col items-center pb-[1cqw] pt-[1.5cqw]">
              <h2
                id="leaderboard-title"
                className={`${SERIF} flex items-center gap-[1.4cqw] bg-gradient-to-b from-[#fff6c7] via-[#fcd34d] to-[#d97706] bg-clip-text text-[5cqw] leading-none tracking-[0.04em] text-transparent [filter:drop-shadow(0_0.35cqw_0_#5b2a06)_drop-shadow(0_0_0.8cqw_rgba(250,204,21,0.45))]`}
              >
                <Trophy className="h-[4.8cqw] w-[4.8cqw] text-[#fcd34d]" aria-hidden />
                LEADERBOARD
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="absolute right-[0.8cqw] top-[1.2cqw] flex h-[max(28px,5.4cqw)] w-[max(28px,5.4cqw)] items-center justify-center text-sky-200/85 transition-colors [filter:drop-shadow(0_0.25cqw_0_rgba(0,0,0,0.55))] hover:text-white"
              >
                <X strokeWidth={4.5} className="h-full w-full" />
              </button>
            </div>

            {/* ---- tabs ---- */}
            <div role="tablist" aria-label="Leaderboard" className="mx-auto mb-[0.8cqw] flex w-fit gap-[0.6cqw] rounded-full border border-sky-400/30 bg-[#050a1e] p-[0.5cqw]">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={board === t.id}
                  onClick={() => setBoard(t.id)}
                  className={`whitespace-nowrap rounded-full px-[1.8cqw] py-[0.7cqw] text-[max(11px,1.9cqw)] font-bold transition-colors ${
                    board === t.id
                      ? "bg-gradient-to-b from-[#ffe27a] to-[#e0a012] text-[#3a2000] shadow-[0_0_1cqw_rgba(252,211,77,0.5)]"
                      : "text-sky-200/80 hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <p className="mb-[1cqw] text-center text-[max(10px,1.8cqw)] font-semibold text-sky-200/75">
              {tab.hint}
              {data?.resetsAt && <> · {resetText(data.resetsAt, now)}</>}
            </p>

            {/* ---- the list: always exactly 5 rows tall, rows 6–10 scroll ---- */}
            <div className="rounded-[2.4cqw] border border-sky-400/25 bg-[#050a1e] p-[1.6cqw] shadow-[inset_0_0.4cqw_1.4cqw_rgba(0,0,0,0.65)]">
              <ol
                className="flex flex-col overflow-y-auto overscroll-contain pr-[0.6cqw] [scrollbar-color:#38bdf8_transparent] [scrollbar-width:thin] [scroll-snap-type:y_mandatory] [&>li]:[scroll-snap-align:start]"
                style={{ height: listHeight, gap: `${GAP}cqw` }}
              >
                {!data && !failed && <p className="m-auto text-[max(13px,2.4cqw)] font-semibold text-sky-200/70">Loading…</p>}
                {!data && failed && <p className="m-auto text-[max(13px,2.4cqw)] font-semibold text-sky-200/70">Couldn't load the leaderboard.</p>}
                {data && data.top.length === 0 && (
                  <p className="m-auto px-[2cqw] text-center text-[max(13px,2.4cqw)] font-semibold text-sky-100/80">
                    {board === "bigwins" ? "No wins yet — be the first!" : "No one has ranked yet — play to earn Rank Points!"}
                  </p>
                )}
                {data?.top.map((r) => <LeaderRow key={r.rank} r={r} board={board} />)}
              </ol>
            </div>

            {/* ---- your rank ---- */}
            <div className="mt-[1.2cqw] flex flex-wrap items-center justify-between gap-x-[2cqw] gap-y-[0.6cqw] rounded-[1.6cqw] border border-cyan-300/40 bg-gradient-to-r from-[#0e2a5c] to-[#14286a] px-[2.2cqw] py-[1.2cqw]">
              <span className="flex items-center gap-[1.2cqw] text-[max(12px,2.2cqw)] font-bold text-sky-100">
                Your rank
                {data?.me && <TierBadge tier={data.me.tier} size="md" />}
              </span>
              <span className="text-[max(12px,2.2cqw)] font-bold text-sky-100">
                {!data ? (
                  "…"
                ) : data.me && data.me.rank > 0 ? (
                  <>
                    <span className="text-cyan-300">#{data.me.rank}</span>
                    <span className={`${SERIF} ml-[1.4cqw] text-[#fde047]`}>{board === "bigwins" ? money(data.me.value) : `${rp(data.me.value)} RP`}</span>
                    {data.me.toNext !== null && (
                      <span className="ml-[1.4cqw] text-[max(10px,1.8cqw)] text-sky-200/75">
                        {rp(data.me.toNext)} RP to #{data.me.rank - 1}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-sky-200/70">{board === "bigwins" ? "No wins yet — play to get ranked" : "Not ranked yet — play to earn RP"}</span>
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
