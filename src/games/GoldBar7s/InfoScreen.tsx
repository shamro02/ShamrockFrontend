import { useState, type CSSProperties, type ReactNode } from "react";
import { GameInfoPopup, type InfoTheme } from "../shared/GameInfoPopup";
import { BRICK_TRIGGER_COUNT, LINE_COUNT, PAYLINES, PAY_KEYS, getGoldBar7sRtpConfig, type PayKey } from "./api";
import { symbolUrl } from "./pixi/symbols";

const TITLE_FONT = "Arial Black, Arial, Helvetica, sans-serif";

export const PAY_LABELS: Record<PayKey, string> = {
  GOLD_SEVEN: "Golden 7",
  SILVER_SEVEN: "Silver 7",
  ANY_SEVEN: "Any 7s",
  BAR3: "Triple Bar",
  BAR2: "Double Bar",
  BAR1: "Single Bar",
  ANY_BAR: "Any Bars",
};

/** The art shown for each paytable row (mixed rows show both / all of their symbols). */
export const PAY_ART: Record<PayKey, ("GOLD_SEVEN" | "SILVER_SEVEN" | "BAR3" | "BAR2" | "BAR1")[]> = {
  GOLD_SEVEN: ["GOLD_SEVEN"],
  SILVER_SEVEN: ["SILVER_SEVEN"],
  ANY_SEVEN: ["GOLD_SEVEN", "SILVER_SEVEN"],
  BAR3: ["BAR3"],
  BAR2: ["BAR2"],
  BAR1: ["BAR1"],
  ANY_BAR: ["BAR3", "BAR2", "BAR1"],
};

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

const fmt = (n: number) => n.toFixed(2);

const INFO_THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #a3201a 0%, #5c0a07 50%, #1e0201 100%)",
  accent: "#ffd23f",
  titleGradient: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  buttonBackground: "linear-gradient(180deg, #ffe066 0%, #f5b400 50%, #d97706 100%)",
  buttonEdge: "#7c2d12",
  titleFont: TITLE_FONT,
};

export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  // Read fresh on open so the popup always reflects the admin's live config.
  const [config] = useState(() => getGoldBar7sRtpConfig());
  const brick = config.brick;

  const payCard = (key: PayKey) => {
    const p = config.payouts[key];
    return (
      <div
        key={key}
        className="flex items-center gap-3 rounded-2xl border border-amber-300/25 bg-gradient-to-b from-white/[0.09] to-white/[0.02] px-3 py-2"
        style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,.12), 0 6px 14px rgba(0,0,0,.35)" }}
      >
        <div className="flex h-[56px] w-[80px] flex-none items-center justify-center gap-0.5">
          {PAY_ART[key].map((s) => (
            <img key={s} src={symbolUrl(s)} alt="" className="max-h-full min-w-0 flex-1 object-contain" />
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-[12px] font-bold sm:text-[14px]" style={{ ...GOLD_TEXT, fontFamily: TITLE_FONT }}>
            {PAY_LABELS[key]}
          </div>
          {([5, 4, 3] as const).map((n) => (
            <div key={n} className="flex items-baseline justify-between text-[12px] leading-[15px]">
              <span className="font-bold text-amber-200">{n} ×</span>
              <span className="w-[54px] text-right font-bold tabular-nums text-lime-300">{fmt(p[`x${n}`] * bet)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const specialCard = (symbol: "WILD" | "BRICK", title: string, body: ReactNode) => (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-500/15 to-rose-500/15 px-3 py-4 sm:flex-row sm:gap-6 sm:px-6">
      <img src={symbolUrl(symbol)} alt={title} className="h-[70px] w-[100px] flex-none object-contain sm:h-[90px] sm:w-[124px]" />
      <div className="flex-1 text-[12px] leading-[16px] text-white/85 sm:text-[13px] sm:leading-[20px]">
        <div className="text-[17px] font-black sm:text-[21px]" style={{ ...GOLD_TEXT, fontFamily: TITLE_FONT }}>
          {title}
        </div>
        {body}
      </div>
    </div>
  );

  const steps: { tab: string; title: string; body: ReactNode }[] = [
    {
      tab: "Paytable",
      title: "PAYTABLE",
      body: (
        <>
          <p className="mb-4 text-center text-[12px] text-white/80 sm:text-[13px]">
            Land <b className="text-amber-300">3, 4 or 5</b> in a row on a payline from the leftmost reel. Amounts shown for your bet of{" "}
            <b className="text-lime-300">{fmt(bet)}</b>. <b className="text-amber-300">Any 7s</b> mixes Golden and Silver 7s;{" "}
            <b className="text-amber-300">Any Bars</b> mixes all three Bars.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{PAY_KEYS.map(payCard)}</div>
        </>
      ),
    },
    {
      tab: "Wild & Bonus",
      title: "2X WILD & GOLD BRICK",
      body: (
        <div className="flex flex-col gap-3 sm:gap-5">
          {specialCard(
            "WILD",
            "2X WILD",
            <ul className="list-disc pl-5">
              <li>Substitutes for every 7 and Bar, on reels 2 to 5.</li>
              <li>
                A winning line with a 2X Wild pays <b className="text-lime-300">double</b> (×2 once, however many Wilds).
              </li>
            </ul>
          )}
          {specialCard(
            "BRICK",
            "GOLD BRICK BONUS",
            <ul className="list-disc pl-5">
              <li>Every Gold Brick carries a value. It pays nothing in the base game.</li>
              <li>
                <b className="text-amber-300">{BRICK_TRIGGER_COUNT} or more</b> Gold Bricks anywhere start the bonus: they are collected, plus extra
                collect rounds, into the <b className="text-lime-300">Brick Value</b>.
              </li>
              <li>
                Then <b className="text-lime-300">{brick.freeSpins} free spins</b>: every Gold Brick that lands pays the Brick Value.
              </li>
            </ul>
          )}
          <div className="rounded-2xl border border-amber-300/25 bg-black/25 p-3">
            <div className="mb-2 text-center text-[13px] font-bold text-amber-200">Collect rounds by Gold Bricks landed</div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {brick.collectRounds.map((rounds, i) => (
                <div key={i} className="rounded-xl border border-amber-300/30 bg-black/30 px-2 py-1 text-center">
                  <div className="text-[12px] font-bold text-amber-200">{i + BRICK_TRIGGER_COUNT} Bricks</div>
                  <div className="text-[14px] font-black text-lime-300">{rounds} round{rounds === 1 ? "" : "s"}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ),
    },
    {
      tab: "Free Spins",
      title: "FREE SPINS",
      body: (
        <ul className="mx-auto max-w-[960px] list-disc space-y-2 pl-6 text-[12px] leading-[16px] text-white/85 sm:text-[13px] sm:leading-[19px]">
          <li>Free spins play automatically at the bet that started them.</li>
          <li>Every Gold Brick that lands pays the Brick Value. Line wins pay as usual.</li>
          <li>
            <b className="text-amber-300">{BRICK_TRIGGER_COUNT}+ Gold Bricks</b> on one free spin add{" "}
            <b className="text-lime-300">+{brick.retriggerSpins} free spins</b>, and their values are added to the Brick Value.
          </li>
          <li>If no Gold Brick lands during the whole bonus, the Brick Value is paid once at the end.</li>
          <li>The bonus total is added to your balance when you tap its result away. Bet changes and AUTO are locked until then.</li>
        </ul>
      ),
    },
    {
      tab: "Reels & Lines",
      title: `${LINE_COUNT} PAYLINES`,
      body: (
        <>
          <p className="mb-4 text-center text-[12px] text-white/80 sm:text-[13px]">
            Each reel stops either on its <b className="text-amber-300">middle row</b> (top and bottom are empty) or on its{" "}
            <b className="text-amber-300">top and bottom rows</b> (middle is empty). Empty spaces never pay. Only the highest win per line is paid;
            wins on different lines are added together.
          </p>
          <div className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-5">
            {PAYLINES.map((line, i) => (
              <PaylineDiagram key={i} number={i + 1} line={line} />
            ))}
          </div>
        </>
      ),
    },
  ];

  return <GameInfoPopup label="Gold Bar 7s rules" theme={INFO_THEME} steps={steps} onClose={onClose} />;
}

function PaylineDiagram({ number, line }: { number: number; line: readonly number[] }) {
  const CELL = 30;
  const GAP = 3;
  const width = 5 * CELL + 4 * GAP;
  const height = 3 * CELL + 2 * GAP;
  const center = (i: number) => i * (CELL + GAP) + CELL / 2;
  const points = line.map((row, reel) => `${center(reel)},${center(row)}`).join(" ");
  return (
    <div className="flex flex-col items-center rounded-xl border border-amber-300/20 bg-black/25 px-2 pb-2 pt-1">
      <div className="mb-1 text-[13px] font-bold text-white/80">LINE {number}</div>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        {Array.from({ length: 15 }, (_, k) => {
          const reel = k % 5;
          const row = Math.floor(k / 5);
          const lit = line[reel] === row;
          return (
            <rect
              key={k}
              x={reel * (CELL + GAP)}
              y={row * (CELL + GAP)}
              width={CELL}
              height={CELL}
              rx={5}
              fill={lit ? "#ffd23f" : "rgba(255,255,255,0.07)"}
              fillOpacity={lit ? 0.55 : 1}
            />
          );
        })}
        <polyline points={points} fill="none" stroke="#ffffff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
      </svg>
    </div>
  );
}
