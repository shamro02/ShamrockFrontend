import type { ReactNode } from "react";
import {
  GameInfoPopup,
  InfoAccent,
  InfoCard,
  InfoGradient,
  InfoLead,
  InfoList,
  InfoMoney,
  InfoPaylineDiagram,
  InfoSymbol,
  type InfoStep,
  type InfoTheme,
} from "../shared/GameInfoPopup";
import { FEATURE_LOOK, SYMBOL_ASSETS } from "./client/assets";
import { assetUrl } from "./client/dom";
import {
  BUY_PRICE_X,
  FEATURES,
  FEATURE_PAYS,
  FEATURE_SPINS,
  FEATURE_TYPES,
  JACKPOT_SEGMENTS,
  LINES,
  PAYS,
  PAY_SYMBOLS,
  REEL_FEATURES,
  SYMBOL_NAMES,
  TRIGGER_COUNT,
  featureMaxX,
  featureMinX,
  type FeatureRule,
  type FeatureType,
  type SymbolId,
} from "./math";

const THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #8c1d12 0%, #4a0a08 50%, #180203 100%)",
  accent: "#ffc83a",
  titleGradient: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  buttonBackground: "linear-gradient(180deg, #ffe066 0%, #f5b400 50%, #d97706 100%)",
  buttonEdge: "#7c2d12",
  titleFont: "'Alfa Slab One', Arial Black, Arial, sans-serif",
};

const money = (n: number) => `$${n.toFixed(2)}`;
const symbolUrl = (id: SymbolId) => assetUrl(SYMBOL_ASSETS[id]);

/** The symbols that make a Fire Reels win: three of the same, or each one that may be in the mix. */
function winIcons(type: FeatureType, rule: FeatureRule): SymbolId[] {
  if (rule.count) return Array.from({ length: rule.count[1] }, () => rule.icons[0]);
  if (rule.jackpot || rule.combo) return rule.icons;
  if (rule.wilds) return [rule.icons[0], rule.icons[0], rule.icons[0]];
  const onReels = (rule.of ?? []).filter((s) => FEATURES[type].strips.some((reel) => reel.includes(s)));
  return onReels.length === 1 ? [onReels[0], onReels[0], onReels[0]] : onReels;
}

/** Rules and pays at the player's bet, in the popup the other slots use. Every number comes from math.ts. */
export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  const payCard = (id: (typeof PAY_SYMBOLS)[number]) => (
    <InfoCard key={id} className="flex items-center gap-3">
      <InfoSymbol src={symbolUrl(id)} size={70} tile />
      <div className="min-w-0 flex-1">
        <InfoGradient>{SYMBOL_NAMES[id]}</InfoGradient>
        {([5, 4, 3] as const).map((n) => (
          <div key={n} className="flex justify-between whitespace-nowrap leading-[18px]">
            <InfoAccent>{n} ×</InfoAccent>
            <InfoMoney>{money(PAYS[id][n - 3] * bet)}</InfoMoney>
          </div>
        ))}
      </div>
    </InfoCard>
  );

  const featureCard = (type: FeatureType) => (
    <InfoCard key={type} className="flex flex-col items-center text-center">
      <img src={assetUrl(FEATURE_LOOK[type].badge)} alt={FEATURES[type].name} draggable={false} className="h-[56px] object-contain sm:h-[72px]" />
      <InfoGradient className="mt-1">{FEATURE_SPINS[type]} FREE SPINS</InfoGradient>
      <div>
        Wins <InfoMoney>{money(featureMinX(type) * bet)}</InfoMoney> to <InfoMoney>{money(featureMaxX(type) * bet)}</InfoMoney>
      </div>
      <div>
        Buy for <InfoAccent>{money(BUY_PRICE_X[type] * bet)}</InfoAccent>
      </div>
    </InfoCard>
  );

  const featureBody = (type: FeatureType): ReactNode => {
    const { rules, table, jackpotSymbol } = FEATURES[type];
    return (
      <>
        <InfoLead>
          <InfoAccent>{FEATURE_SPINS[type]} free spins</InfoAccent> on 3 reels. All spins together win{" "}
          <InfoMoney>{money(featureMinX(type) * bet)}</InfoMoney> to <InfoMoney>{money(featureMaxX(type) * bet)}</InfoMoney> at your bet of{" "}
          <InfoMoney>{money(bet)}</InfoMoney>.
        </InfoLead>
        <InfoList items={[...rules, "If a line matches more than one win, only the highest is paid."]} />
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
          {table.map((rule) => (
            <InfoCard key={rule.id} className="flex items-center gap-3">
              <div className="flex flex-none items-center gap-1">
                {winIcons(type, rule).map((id, i) => (
                  <InfoSymbol key={i} src={symbolUrl(id)} alt={SYMBOL_NAMES[id]} size={44} tile />
                ))}
              </div>
              <div className="min-w-0 flex-1 font-bold leading-tight">{rule.label}</div>
              {rule.jackpot ? <InfoAccent>JACKPOT GAME</InfoAccent> : <InfoMoney>{money(rule.pay * bet)}</InfoMoney>}
            </InfoCard>
          ))}
        </div>
        {jackpotSymbol && (
          <InfoCard className="mt-4 text-center">
            <InfoGradient className="text-[20px]">JACKPOT GAME PRIZES</InfoGradient>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              {[...JACKPOT_SEGMENTS].sort((a, b) => b - a).map((x, i) => (
                <span key={i} className="rounded-lg border border-white/20 bg-black/30 px-2 py-0.5">
                  <InfoMoney>{money(x * bet)}</InfoMoney>
                </span>
              ))}
            </div>
          </InfoCard>
        )}
      </>
    );
  };

  const steps: InfoStep[] = [
    {
      tab: "Pays",
      title: "PAYTABLE",
      body: (
        <>
          <InfoLead>
            Land <InfoAccent>3, 4 or 5</InfoAccent> of the same symbol on a line, starting from the left reel. Amounts are for your bet of{" "}
            <InfoMoney>{money(bet)}</InfoMoney>.
          </InfoLead>
          <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-3 sm:gap-3">{PAY_SYMBOLS.map(payCard)}</div>
        </>
      ),
    },
    {
      tab: "Bonus",
      title: "FIRE REELS BONUS",
      body: (
        <>
          <div className="mb-3 flex justify-center gap-2 sm:gap-3">
            {REEL_FEATURES.map((id) => (
              <InfoSymbol key={id} src={symbolUrl(id)} alt={SYMBOL_NAMES[id]} size={64} tile />
            ))}
          </div>
          <InfoList
            items={[
              <>
                Each reel has one bonus symbol. Land <InfoAccent>any {TRIGGER_COUNT} or more</InfoAccent> to start the Fire Reels free spins.
              </>,
              <>The bonus you play is picked at random from the symbols that landed. FIRE counts, but has no free spins of its own.</>,
              <>
                With <InfoAccent>BUY BONUS</InfoAccent> you go straight to the free spins you choose. You always get at least{" "}
                <InfoMoney>{FEATURE_PAYS[0][0] * 100}%</InfoMoney> of the price back, and up to{" "}
                <InfoMoney>{FEATURE_PAYS[FEATURE_PAYS.length - 1][0]}x</InfoMoney> the price.
              </>,
            ]}
          />
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">{FEATURE_TYPES.map(featureCard)}</div>
        </>
      ),
    },
    ...([["ruby", "Ruby"], ["double", "Double"], ["triple", "Triple"], ["wildfire", "Wild Fire"]] as const).map(
      ([type, tab]): InfoStep => ({ tab, title: FEATURES[type].name, body: featureBody(type) })
    ),
    {
      tab: "Lines",
      title: `${LINES.length} LINES`,
      body: (
        <>
          <InfoLead>
            All {LINES.length} lines are always active. Your bet covers all of them, and wins on different lines are added together.
          </InfoLead>
          <div className="grid grid-cols-2 gap-2 max-[559px]:[zoom:0.8] min-[560px]:grid-cols-3 sm:gap-3 xl:grid-cols-5">
            {LINES.map((line, i) => (
              <InfoPaylineDiagram key={i} number={i + 1} line={line} />
            ))}
          </div>
        </>
      ),
    },
  ];

  return <GameInfoPopup label="Hot 7 rules" theme={THEME} compact steps={steps} onClose={onClose} />;
}
