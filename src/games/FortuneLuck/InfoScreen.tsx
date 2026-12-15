import { useState, type CSSProperties, type ReactNode } from "react";
import { GameInfoPopup, type InfoTheme } from "../shared/GameInfoPopup";
import { PAY_SYMBOLS, UNITS_PER_BET, getFortuneLuckRtpConfig, type PaySymbol } from "./api";
import { symbolUrl } from "./symbols";

const TITLE_FONT = "Arial Black, Arial, Helvetica, sans-serif";

const GOLD_TEXT: CSSProperties = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

const fmt = (n: number) => n.toFixed(2);

const INFO_THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #147a4c 0%, #064028 50%, #02140c 100%)",
  accent: "#ffd23f",
  titleGradient: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  buttonBackground: "linear-gradient(180deg, #ffe066 0%, #f5b400 50%, #d97706 100%)",
  buttonEdge: "#7c2d12",
  titleFont: TITLE_FONT,
};

export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  // Read fresh on open so the popup always reflects the admin's live config.
  const [config] = useState(() => getFortuneLuckRtpConfig());
  const unit = bet / UNITS_PER_BET;

  const payCard = (key: PaySymbol) => {
    const p = config.payouts[key];
    return (
      <div
        key={key}
        className="flex items-center gap-3 rounded-2xl border border-amber-300/25 bg-gradient-to-b from-white/[0.09] to-white/[0.02] px-3 py-2"
        style={{ boxShadow: "inset 0 1px 0 rgba(255,255,255,.12), 0 6px 14px rgba(0,0,0,.35)" }}
      >
        <img src={symbolUrl(key)} alt="" className="h-[56px] w-[56px] flex-none object-contain" />
        <div className="min-w-0 flex-1">
          {([5, 4, 3] as const).map((n) => (
            <div key={n} className="flex items-baseline justify-between text-[12px] leading-[16px]">
              <span className="font-bold text-amber-200">{n} ×</span>
              <span className="w-[54px] text-right font-bold tabular-nums text-lime-300">{fmt(p[`x${n}`] * unit)}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const special = (src: string, title: string, body: ReactNode) => (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-amber-300/40 bg-gradient-to-r from-amber-500/15 to-rose-500/15 px-3 py-4 sm:flex-row sm:gap-6 sm:px-6">
      <img src={src} alt={title} className="h-[80px] w-[80px] flex-none object-contain" />
      <div className="flex-1 text-[12px] leading-[17px] text-white/85 sm:text-[13px] sm:leading-[20px]">
        <div className="text-[17px] font-black sm:text-[21px]" style={{ ...GOLD_TEXT, fontFamily: TITLE_FONT }}>
          {title}
        </div>
        {body}
      </div>
    </div>
  );

  const fg = config.freeGame;
  const lf = config.vaultLock;

  const steps: { tab: string; title: string; body: ReactNode }[] = [
    {
      tab: "Paytable",
      title: "PAYTABLE",
      body: (
        <>
          <p className="mb-4 text-center text-[12px] text-white/80 sm:text-[13px]">
            <b className="text-amber-300">243 ways</b>: 3, 4 or 5 of a kind on adjacent reels from the leftmost reel, on any row. Each way pays.
            Amounts shown for your bet of <b className="text-lime-300">{fmt(bet)}</b>.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{PAY_SYMBOLS.map(payCard)}</div>
        </>
      ),
    },
    {
      tab: "Wild & Coins",
      title: "WILD & RED COINS",
      body: (
        <div className="flex flex-col gap-3 sm:gap-5">
          {special(
            symbolUrl("WILD"),
            "WILD",
            <ul className="list-disc pl-5">
              <li>Appears on reels 2, 3 and 4 only.</li>
              <li>Substitutes for every symbol except coins.</li>
            </ul>
          )}
          {special(
            symbolUrl("RED"),
            "RED COIN",
            <ul className="list-disc pl-5">
              <li>Every red coin shows its value.</li>
              <li>
                <b className="text-amber-300">{config.redCoin.triggerCount} or more</b> red coins pay their total and start the{" "}
                <b className="text-lime-300">Bonus Choice</b>.
              </li>
            </ul>
          )}
        </div>
      ),
    },
    {
      tab: "Free Spins",
      title: "FREE SPINS",
      body: (
        <div className="flex flex-col gap-3 sm:gap-5">
          {special(
            symbolUrl("GOLD"),
            `${fg.spins} FREE SPINS`,
            <ul className="list-disc pl-5">
              <li>Free games play at the bet that started them; ways wins pay as usual.</li>
              <li>Gold coin points add up and are paid at the end of the feature.</li>
              <li>
                <b className="text-amber-300">{fg.retriggerCount}+ gold coins</b> on one spin give <b className="text-lime-300">+{fg.retriggerSpins} free spins</b>.
              </li>
              <li>
                Every free spin has a chance of the <b className="text-lime-300">Full Board Bonus</b>: {fg.fullReelX}× the bet.
              </li>
              {config.buyFeatureX > 0 && (
                <li>
                  <b className="text-amber-300">Special Feature</b>: for {config.buyFeatureX}× the bet the next spin lands {config.redCoin.triggerCount} red coins; then choose Free Spins or Fortune.
                </li>
              )}
            </ul>
          )}
        </div>
      ),
    },
    {
      tab: "Fortune",
      title: "FORTUNE",
      body: (
        <div className="flex flex-col gap-3 sm:gap-5">
          {special(
            symbolUrl("GOLD"),
            "GOLD COIN",
            <ul className="list-disc pl-5">
              <li>Sticks in place until the feature ends.</li>
              <li>As it lands it collects the points of every red coin on the reels; after that, of every new red coin.</li>
            </ul>
          )}
          {special(
            symbolUrl("GREEN"),
            "GREEN COIN",
            <ul className="list-disc pl-5">
              <li>Sticks in place until the feature ends.</li>
              <li>{lf.greenCollectsEverySpin ? "Every spin it" : "When it lands it"} collects the points of every red, gold and other green coin.</li>
              <li>Red coins stick too. They are paid only through the gold and green coins that collect them.</li>
            </ul>
          )}
          {special(
            symbolUrl("PLUS"),
            "+1 SPIN",
            <ul className="list-disc pl-5">
              <li>
                {lf.spins} spins to start. Each +1 SPIN symbol adds one more spin.
              </li>
              <li>
                Coins on every position in one spin pay the <b className="text-lime-300">Full Board Bonus</b>: {lf.fullReelX}× the bet.
              </li>
              <li>At the end the gold and green coins' points are paid. Every bonus screen waits for your tap.</li>
            </ul>
          )}
        </div>
      ),
    },
  ];

  return <GameInfoPopup label="Fortune Luck rules" theme={INFO_THEME} steps={steps} onClose={onClose} />;
}
