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
import { assetUrl, symbolUrl } from "./client/files";
import {
  BONUS_FRUIT,
  BONUS_FRUITS,
  BONUS_LANES,
  BONUS_PILE,
  BONUS_STAGES,
  BONUS_TRIGGER,
  FREE_SPINS,
  LINES,
  METER_FULL,
  METER_PER_LINE,
  PAYLINES,
  PAYTABLE,
  SYMBOL_IDS,
  SYMBOL_NAMES,
  linePlay,
  type PaySymbol,
} from "./math";

const THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #8a4a1c 0%, #4e2810 50%, #1f0d04 100%)",
  accent: "#ffd23f",
  titleGradient: "linear-gradient(180deg, #f6ffd0 0%, #c9e81c 45%, #5fae14 100%)",
  buttonBackground: "linear-gradient(180deg, #e2f56a 0%, #9ccf1a 50%, #4f9f12 100%)",
  buttonEdge: "#28520a",
  titleFont: "'Lilita One', Arial Black, Arial, sans-serif",
};

const money = (n: number) => `$${n.toFixed(2)}`;
const PAY_SYMBOLS = SYMBOL_IDS.filter((id): id is PaySymbol => id !== "bonus");

/** Rules and pays at the player's bet, in the popup the other slots use. Every number comes from math.ts. */
export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  const line = linePlay(bet);
  const steps: InfoStep[] = [
    {
      tab: "Pays",
      title: "PAYTABLE",
      body: (
        <>
          <InfoLead>
            Land <InfoAccent>3, 4 or 5</InfoAccent> of the same symbol on a line, starting from the left reel. Amounts are for your bet of <InfoMoney>{money(bet)}</InfoMoney>.
          </InfoLead>
          <div className="grid grid-cols-1 gap-2 min-[560px]:grid-cols-2 sm:gap-3 lg:grid-cols-4">
            {PAY_SYMBOLS.map((id) => (
              <InfoCard key={id} className="flex items-center gap-3">
                <InfoSymbol src={symbolUrl(id)} size={70} tile />
                <div className="min-w-0 flex-1">
                  <InfoGradient>{SYMBOL_NAMES[id]}</InfoGradient>
                  {([5, 4, 3] as const).map((n) => (
                    <div key={n} className="flex justify-between whitespace-nowrap leading-[18px]">
                      <InfoAccent>{n} ×</InfoAccent>
                      <InfoMoney>{money(PAYTABLE[id][n - 3] * line)}</InfoMoney>
                    </div>
                  ))}
                </div>
              </InfoCard>
            ))}
          </div>
          <InfoList
            items={[
              <>
                The <InfoAccent>Scarecrow is WILD</InfoAccent>: it stands in for every symbol except the tractor.
              </>,
              "Each line pays its highest win. Wins on different lines are added together.",
            ]}
          />
        </>
      ),
    },
    {
      tab: "Combos",
      title: "COMBOS AND FREE SPINS",
      body: (
        <>
          <div className="mb-3 flex justify-center">
            <img src={assetUrl("ui_freespin_header_sign")} alt="Free Spin" draggable={false} className="w-full max-w-[420px] object-contain" />
          </div>
          <InfoList
            items={[
              <>
                <InfoAccent>Combos:</InfoAccent> winning symbols disappear, the ones above fall down and new ones drop in. As long as they win, the same spin keeps paying.
              </>,
              <>
                Every winning line fills the <InfoAccent>FREE % meter</InfoAccent> by <InfoMoney>{METER_PER_LINE}%</InfoMoney>. Two lines at once fill it by {2 * METER_PER_LINE}%, three by {3 * METER_PER_LINE}%.
              </>,
              <>
                At <InfoMoney>{METER_FULL}%</InfoMoney> you get <InfoAccent>{FREE_SPINS} Free Spins</InfoAccent> at the same bet.
              </>,
              "A spin without any win sets the meter back to 0%.",
              "Each bet amount has its own meter. Free Spins do not fill it, and have no tractors.",
            ]}
          />
        </>
      ),
    },
    {
      tab: "Bonus",
      title: "TREASURE RUN",
      body: (
        <>
          <div className="mb-3 flex justify-center gap-2 sm:gap-3">
            {Array.from({ length: BONUS_TRIGGER }, (_, i) => (
              <InfoSymbol key={i} src={symbolUrl("bonus")} alt={SYMBOL_NAMES.bonus} size={72} tile />
            ))}
          </div>
          <InfoList
            items={[
              <>
                Land <InfoAccent>{BONUS_TRIGGER} or more tractors</InfoAccent> anywhere to start Treasure Run. They count once all combos are over.
              </>,
              <>
                Pick one of <InfoAccent>{BONUS_LANES} lanes</InfoAccent>, {BONUS_STAGES} times. The tractor collects every fruit on the lane you pick.
              </>,
              <>
                At the end it crashes into the fruit pile for a prize of <InfoMoney>{money(BONUS_PILE[0] * line)}</InfoMoney> to{" "}
                <InfoMoney>{money(BONUS_PILE[BONUS_PILE.length - 1] * line)}</InfoMoney>.
              </>,
            ]}
          />
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            {BONUS_FRUITS.map((fruit) => (
              <InfoCard key={fruit} className="flex flex-col items-center text-center">
                <InfoSymbol src={symbolUrl(fruit)} size={64} tile />
                <InfoGradient className="mt-1">{SYMBOL_NAMES[fruit]}</InfoGradient>
                <InfoMoney>{money(BONUS_FRUIT[fruit] * line)}</InfoMoney>
              </InfoCard>
            ))}
          </div>
        </>
      ),
    },
    {
      tab: "Lines",
      title: `${LINES} LINES`,
      body: (
        <>
          <InfoLead>
            All {LINES} lines are always active. Your bet covers all of them: <InfoMoney>{money(line)}</InfoMoney> a line.
          </InfoLead>
          <div className="grid grid-cols-2 gap-2 max-[559px]:[zoom:0.8] min-[560px]:grid-cols-3 sm:gap-3 xl:grid-cols-5">
            {PAYLINES.map((rows, i) => (
              <InfoPaylineDiagram key={i} number={i + 1} line={[...rows]} />
            ))}
          </div>
        </>
      ),
    },
  ];

  return <GameInfoPopup label="Milky Moolah rules" theme={THEME} compact steps={steps} onClose={onClose} />;
}
