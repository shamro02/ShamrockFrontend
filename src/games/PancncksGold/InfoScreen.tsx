import { useState, type CSSProperties, type ReactNode } from "react";
import { GameInfoPopup, InfoControls, type InfoTheme } from "../shared/GameInfoPopup";
import { CARD_SYMBOLS, LINE_COUNT, MULTIPLIER_SYMBOLS, PAYLINES, PAY_KEYS, getPancncksGoldRtpConfig, type PGSymbol, type PayKey } from "./api";
import { symbolUrl } from "./pixi/symbols";

const TITLE_FONT = "Arial Black, Arial, Helvetica, sans-serif";

export const PAY_LABELS: Record<PayKey, string> = {
  BEER: "Beer",
  HAT: "Hat",
  HORSESHOE: "Horseshoe",
  PIPE: "Pipe",
  CARDS: "Any 10 J Q K A",
};

/** The art shown for each paytable row (the cards row shows all five). */
export const PAY_ART: Record<PayKey, PGSymbol[]> = {
  BEER: ["BEER"],
  HAT: ["HAT"],
  HORSESHOE: ["HORSESHOE"],
  PIPE: ["PIPE"],
  CARDS: CARD_SYMBOLS,
};

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

const fmt = (n: number) => n.toFixed(2);

const INFO_THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #1f7a3a 0%, #0d3f22 50%, #04170c 100%)",
  accent: "#ffd23f",
  titleGradient: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  buttonBackground: "linear-gradient(180deg, #ffe066 0%, #f5b400 50%, #d97706 100%)",
  buttonEdge: "#7c2d12",
  titleFont: TITLE_FONT,
};

export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  // Read fresh on open so the popup always reflects the admin's live config.
  const [config] = useState(() => getPancncksGoldRtpConfig());
  const lineBet = bet / LINE_COUNT;

  const payCard = (key: PayKey) => {
    const p = config.payouts[key];
    return (
      <div
        key={key}
        className="flex items-center gap-3 rounded-2xl border border-amber-300/25 bg-gradient-to-b from-white/[0.09] to-white/[0.02] px-3 py-2"
        style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,.12), 0 6px 14px rgba(0,0,0,.35)" }}
      >
        <div className="flex h-[56px] w-[96px] flex-none items-center justify-center gap-0.5">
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
              <span className="w-[54px] text-right font-bold tabular-nums text-lime-300">{fmt(p[`x${n}`] * lineBet)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const specialCard = (art: PGSymbol[], title: string, body: ReactNode) => (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-emerald-500/15 to-amber-500/15 px-3 py-4 sm:flex-row sm:gap-6 sm:px-6">
      <div className="flex h-[80px] flex-none items-center gap-1">
        {art.map((s) => (
          <img key={s} src={symbolUrl(s)} alt="" className="h-[70px] w-[70px] object-contain sm:h-[80px] sm:w-[80px]" />
        ))}
      </div>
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
            Land <b className="text-amber-300">3, 4 or 5</b> in a row on a payline from the leftmost reel. Your bet of{" "}
            <b className="text-lime-300">{fmt(bet)}</b> is shared over all {LINE_COUNT} lines; each winning line pays its prize × (bet ÷ {LINE_COUNT}). Amounts
            below are per line at your bet (rounded to the cent; a spin's total win is rounded once). <b className="text-amber-300">10, J, Q, K and A</b> pay
            in any mix, e.g. 10-K-A.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{PAY_KEYS.map(payCard)}</div>
        </>
      ),
    },
    {
      tab: "Wild",
      title: "WILD MULTIPLIERS",
      body: (
        <div className="flex flex-col gap-3 sm:gap-5">
          {specialCard(
            ["WILD"],
            "WILD",
            <ul className="list-disc pl-5">
              <li>Lands on reels 2 to 5.</li>
              <li>
                When it lands it turns into a <b className="text-lime-300">2X, 3X, 4X or 5X</b> multiplier.
              </li>
            </ul>
          )}
          {specialCard(
            MULTIPLIER_SYMBOLS,
            "2X · 3X · 4X · 5X",
            <ul className="list-disc pl-5">
              <li>Substitute for every symbol.</li>
              <li>Multiply the win of every line they are part of by the amount shown.</li>
              <li>
                Two or more on one winning line <b className="text-lime-300">add together</b>: 2X and 3X make 5X.
              </li>
            </ul>
          )}
        </div>
      ),
    },
    {
      tab: "Paylines",
      title: `${LINE_COUNT} PAYLINES`,
      body: (
        <>
          <p className="mb-4 text-center text-[12px] text-white/80 sm:text-[13px]">
            All {LINE_COUNT} lines are always played. Only the highest win per line is paid; wins on different lines are added together.
          </p>
          <div className="grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-5">
            {PAYLINES.map((line, i) => (
              <PaylineDiagram key={i} number={i + 1} line={line} />
            ))}
          </div>
        </>
      ),
    },
    {
      tab: "Controls",
      title: "HOW TO PLAY",
      body: (
        <InfoControls
          rows={[
            ["Spin", "Spin the reels at the current bet."],
            ["− / +", "Lower or raise your bet."],
            ["Fast", "Spins the reels faster. It doesn't change the odds or payouts."],
            ["Auto", "Keeps spinning until you press it again or your balance runs out."],
            ["☰ Menu", "Opens the menu: Home (back to the lobby), Sound settings, and Info (this screen)."],
            [
              "Wins",
              "Winning symbols are boxed in green and pulse; then each winning line is shown on its own, with its win in big gold numbers.",
            ],
          ]}
        />
      ),
    },
  ];

  return <GameInfoPopup label="Pancnck's Gold rules" theme={INFO_THEME} steps={steps} onClose={onClose} />;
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
