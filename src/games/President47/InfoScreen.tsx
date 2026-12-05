import { useState, CSSProperties, ReactNode } from "react";
import { GameInfoPopup, InfoTheme } from "../shared/GameInfoPopup";
import { getPresident47RtpConfig, LINE_COUNT, PAYLINES, REGULAR_SYMBOLS, RegularSymbol } from "./api";
import { symbolUrl } from "./pixi/symbols";
import { minRangeLabel } from "../shared/bonusRoundMinimum";

/** Rules / info popup (the shared stepped GameInfoPopup) in President 47's red, blue and gold. */

const TITLE_FONT = "Arial Black, Arial, Helvetica, sans-serif";

const SYMBOL_NAMES: Record<RegularSymbol, string> = {
  LADY: "First Lady",
  USA: "USA",
  AEROPLANE: "Air Force One",
  FAKE: "Fake News",
  FORTY_SEVEN: "47th",
  K: "K",
  Q: "Q",
  J: "J",
};

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

const fmt = (n: number) => n.toFixed(2);

const INFO_THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #8a1538 0%, #4d0a26 50%, #14051f 100%)",
  accent: "#ffd23f",
  titleGradient: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  buttonBackground: "linear-gradient(180deg, #ffe066 0%, #f5b400 50%, #d97706 100%)",
  buttonEdge: "#7c2d12",
  titleFont: TITLE_FONT,
};

export function InfoScreen({ bet, lineColors, onClose }: { bet: number; lineColors: string[]; onClose: () => void }) {
  // Read fresh on open so the popup always reflects the admin's live config.
  const [config] = useState(() => getPresident47RtpConfig());
  const rules = config.scatterRules;

  const symbolCard = (s: RegularSymbol) => {
    const p = config.symbolPayouts[s];
    return (
      <div
        key={s}
        className="flex items-center gap-3 rounded-2xl border border-amber-300/25 bg-gradient-to-b from-white/[0.09] to-white/[0.02] px-3 py-2"
        style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,.12), 0 6px 14px rgba(0,0,0,.35)" }}
      >
        <img src={symbolUrl(s)} alt={SYMBOL_NAMES[s]} className="h-[46px] w-[54px] flex-none object-contain sm:h-[60px] sm:w-[70px]" />
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-[12px] font-bold sm:text-[14px]" style={{ ...GOLD_TEXT, fontFamily: TITLE_FONT }}>
            {SYMBOL_NAMES[s]}
          </div>
          {([5, 4, 3] as const).map((n) => {
            const mult = p[`x${n}`];
            return (
              <div key={n} className="flex items-baseline justify-between text-[12px] leading-[14px] sm:text-[11px] sm:leading-[15px]">
                <span className="font-bold text-amber-200">{n} ×</span>
                <span className="text-white/60">{mult}x</span>
                <span className="w-[44px] text-right font-bold tabular-nums text-lime-300 sm:w-[54px]">{fmt(mult * bet)}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const specialCard = (symbol: "TRUMP" | "JOKER" | "WILD", title: string, body: ReactNode) => (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-rose-500/15 to-blue-500/15 px-3 py-4 sm:flex-row sm:gap-6 sm:px-6">
      <img src={symbolUrl(symbol)} alt={title} className="h-[70px] w-[82px] flex-none object-contain sm:h-[96px] sm:w-[112px]" />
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
      tab: "Symbols",
      title: "PAYTABLE",
      body: (
        <>
          <p className="mb-4 text-center text-[12px] text-white/80 sm:text-[13px]">
            Land <b className="text-amber-300">3, 4 or 5 matching symbols</b> on a payline, starting from the leftmost reel. Each winning line pays{" "}
            <b className="text-amber-300">bet × x</b>, and all winning lines are added together. Amounts shown for your bet of{" "}
            <b className="text-lime-300">{fmt(bet)}</b>.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{REGULAR_SYMBOLS.map(symbolCard)}</div>
        </>
      ),
    },
    {
      tab: "Bonus",
      title: "WILD, TRUMP & JOKER",
      body: (
        <div className="flex flex-col gap-3 sm:gap-5">
          {specialCard(
            "WILD",
            "WILD",
            <ul className="list-disc pl-5">
              <li>
                Substitutes for <b className="text-amber-300">every paying symbol</b> to complete a winning line.
              </li>
              <li>
                Appears on <b className="text-amber-300">reels 2, 3, 4 and 5</b>. It does not replace Trump or Joker.
              </li>
            </ul>
          )}
          {specialCard(
            "TRUMP",
            "TRUMP",
            <ul className="list-disc pl-5">
              <li>
                <b className="text-amber-300">3 or more</b> anywhere on the reels start <b className="text-lime-300">{rules.trumpFreeGames} FREE GAMES</b>.
              </li>
              <li>
                During free games, every Trump that lands adds <b className="text-lime-300">+{rules.trumpExtraFreeGames} free game</b>.
              </li>
            </ul>
          )}
          {specialCard(
            "JOKER",
            "JOKER",
            <>
              <p>Anywhere on the reels, in the base game:</p>
              <div className="mt-2 flex gap-3">
                {(
                  [
                    ["3", rules.jokerFreeGames.x3],
                    ["4", rules.jokerFreeGames.x4],
                    ["5+", rules.jokerFreeGames.x5],
                  ] as const
                ).map(([n, games]) => (
                  <div key={n} className="flex-1 rounded-xl border border-amber-300/30 bg-black/30 px-3 py-1 text-center">
                    <div className="text-[12px] font-bold text-amber-200">{n} Jokers</div>
                    <div className="text-[14px] font-black text-lime-300 sm:text-[16px]">{games} Free Games</div>
                  </div>
                ))}
              </div>
            </>
          )}
          <p className="text-center text-[12px] text-white/70">Trumps and Jokers pay no prize of their own. Trumps and Jokers on the same spin add their free games together.</p>
        </div>
      ),
    },
    {
      tab: "Paylines",
      title: `${LINE_COUNT} PAYLINES`,
      body: (
        <>
          <p className="mb-4 text-center text-[12px] text-white/80 sm:text-[13px]">
            Wins pay <b className="text-amber-300">left to right</b> from the first reel. Only the highest win per line is paid; wins on different lines are
            added together.
          </p>
          <div className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-5">
            {PAYLINES.map((line, i) => (
              <PaylineDiagram key={i} number={i + 1} line={line} color={lineColors[i] ?? "#ffd23f"} />
            ))}
          </div>
        </>
      ),
    },
    {
      tab: "Free Games",
      title: "FREE GAMES",
      body: (
        <ul className="mx-auto max-w-[960px] list-disc space-y-2 pl-6 text-[12px] leading-[16px] text-white/85 sm:text-[13px] sm:leading-[19px]">
          <li>
            <b className="text-amber-300">3+ Trumps</b> start {rules.trumpFreeGames} free games;{" "}
            <b className="text-amber-300">3 / 4 / 5+ Jokers</b> start {rules.jokerFreeGames.x3} / {rules.jokerFreeGames.x4} / {rules.jokerFreeGames.x5}.
          </li>
          <li>Free games play automatically at the same bet that started them.</li>
          <li>
            Every <b className="text-amber-300">Trump</b> that lands during free games adds{" "}
            <b className="text-lime-300">+{rules.trumpExtraFreeGames} free game</b> — one Trump, one more free game. Jokers never appear during free
            games.
          </li>
          <li>
            Every round pays at least a random <b className="text-lime-300">{minRangeLabel(config.freeSpinMinRange)}</b> your bet in total; the total is added to your balance when
            you tap its result away.
          </li>
          <li>Bet changes and AUTO are locked until the round ends; AUTO switches off when it does.</li>
        </ul>
      ),
    },
  ];

  return <GameInfoPopup label="President 47 rules" theme={INFO_THEME} steps={steps} onClose={onClose} />;
}

/** One payline drawn as a mini 5x3 grid with its path traced through the lit cells. */
function PaylineDiagram({ number, line, color }: { number: number; line: readonly number[]; color: string }) {
  const CELL = 34;
  const GAP = 3;
  const width = 5 * CELL + 4 * GAP;
  const height = 3 * CELL + 2 * GAP;
  const center = (i: number) => i * (CELL + GAP) + CELL / 2;
  const points = line.map((row, reel) => `${center(reel)},${center(row)}`).join(" ");
  return (
    <div className="flex flex-col items-center rounded-xl border border-amber-300/20 bg-black/25 px-2 pb-2 pt-1">
      <div className="mb-1 flex items-center gap-2 text-[14px] font-bold text-white/80">
        <span className="inline-block h-[12px] w-[12px] rounded-sm" style={{ backgroundColor: color }} />
        LINE {number}
      </div>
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
              fill={lit ? color : "rgba(255,255,255,0.07)"}
              fillOpacity={lit ? 0.55 : 1}
              stroke={lit ? color : "none"}
              strokeWidth={2}
            />
          );
        })}
        <polyline points={points} fill="none" stroke="#ffffff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" opacity={0.9} />
      </svg>
    </div>
  );
}
