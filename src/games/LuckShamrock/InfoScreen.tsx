import { GameInfoPopup, InfoAccent, InfoCard, InfoGradient, InfoLead, InfoList, InfoMoney, InfoPaylineDiagram, InfoSymbol, type InfoStep, type InfoTheme } from "../shared/GameInfoPopup";
import { assetUrl, symbolUrl } from "./client/files";
import { LINES, LINE_PAYS, PAYLINES, POT_PRIZES, POT_SPINS, REGULAR_SYMBOLS, SCATTER_PAYS, SPECIAL_SYMBOLS, SYMBOL_NAMES, cents, freeGames, lineBet } from "./math";

const THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #1f6b2e 0%, #0d3d1a 50%, #041a0a 100%)",
  accent: "#ffd23f",
  titleGradient: "linear-gradient(180deg, #fffbd0 0%, #ffd23e 45%, #d98a10 100%)",
  buttonBackground: "linear-gradient(180deg, #c8f56a 0%, #6fc92a 50%, #2f8f1c 100%)",
  buttonEdge: "#0f4210",
  titleFont: "'Lilita One', Arial Black, Arial, sans-serif",
};

const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const COUNTS = [3, 4, 5] as const;

/** Rules and pays at the player's bet, in the popup the other slots use. Every number comes from math.ts. */
export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  const line = lineBet(bet);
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
            {REGULAR_SYMBOLS.map((id) => (
              <InfoCard key={id} className="flex items-center gap-3">
                <InfoSymbol src={symbolUrl(id)} size={70} tile />
                <div className="min-w-0 flex-1">
                  <InfoGradient>{SYMBOL_NAMES[id]}</InfoGradient>
                  {([5, 4, 3] as const).map((n) => (
                    <div key={n} className="flex justify-between whitespace-nowrap leading-[18px]">
                      <InfoAccent>{n} ×</InfoAccent>
                      <InfoMoney>{money(cents(LINE_PAYS[id][n - 3] * line))}</InfoMoney>
                    </div>
                  ))}
                </div>
              </InfoCard>
            ))}
          </div>
          <InfoList
            items={[
              <>
                The <InfoAccent>WILD</InfoAccent> stands in for every symbol except the Rainbow. A line of wilds alone pays as {SYMBOL_NAMES[REGULAR_SYMBOLS[0]]}.
              </>,
              "Each line pays its highest win. Wins on different lines are added together.",
            ]}
          />
        </>
      ),
    },
    {
      tab: "Rainbow",
      title: "WILD RAINBOW",
      body: (
        <>
          <div className="mb-3 flex items-center justify-center gap-3">
            <InfoSymbol src={symbolUrl("scatter")} alt={SYMBOL_NAMES.scatter} size={84} tile />
            <img src={assetUrl("sym_wild_expanded_reel")} alt="A whole reel of wilds" draggable={false} className="h-[150px] object-contain" />
          </div>
          <InfoList
            items={[
              <>
                A <InfoAccent>Rainbow on reel 2, 3 or 4</InfoAccent> turns that whole reel WILD.
              </>,
              "Each reel is checked on its own: one Rainbow turns one reel, two turn two, three turn all three.",
              "Reels 1 and 5 never turn wild.",
              "It works in the Free Games too, and every Rainbow still counts towards the Free Games.",
            ]}
          />
        </>
      ),
    },
    {
      tab: "Free Games",
      title: "FREE GAMES",
      body: (
        <>
          <div className="mx-auto mb-4 grid max-w-[820px] grid-cols-3 gap-2 sm:gap-3">
            {COUNTS.map((n) => (
              <InfoCard key={n} className="flex flex-col items-center text-center">
                <InfoGradient>{n} Rainbows</InfoGradient>
                <InfoAccent>{freeGames(n)} Free Games</InfoAccent>
                <InfoMoney>+ {money(cents(SCATTER_PAYS[n - 3] * bet))}</InfoMoney>
              </InfoCard>
            ))}
          </div>
          <InfoList
            items={[
              <>
                Land <InfoAccent>3 or more Rainbows</InfoAccent> anywhere to start the Free Games. They are played at the same bet.
              </>,
              <>
                <InfoAccent>{SPECIAL_SYMBOLS} Special Symbols</InfoAccent> are picked first. Only these, the WILD and the Rainbow appear on the reels.
              </>,
              "3 or more Rainbows during the Free Games add more of them.",
            ]}
          />
        </>
      ),
    },
    {
      tab: "Pot of Gold",
      title: "POT OF GOLD",
      body: (
        <>
          <div className="mb-3 flex justify-center">
            <InfoSymbol src={symbolUrl("wild")} alt={SYMBOL_NAMES.wild} size={96} tile />
          </div>
          <InfoList
            items={[
              <>
                A spin counts when a <InfoAccent>WILD is part of a win</InfoAccent>, or when 2 or more Rainbows land.
              </>,
              <>
                Every <InfoAccent>{POT_SPINS}rd</InfoAccent> spin that counts also pays the Pot of Gold: {POT_PRIZES.map((p) => `${p.mult}×`).join(", ").replace(/, ([^,]*)$/, " or $1")} the average bet of those {POT_SPINS} spins.
              </>,
              "Free Games count too. The pot keeps its count when you leave the game.",
            ]}
          />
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
              <InfoPaylineDiagram key={i} number={i + 1} line={rows} />
            ))}
          </div>
        </>
      ),
    },
  ];

  return <GameInfoPopup label="Luck Shamrock rules" theme={THEME} compact steps={steps} onClose={onClose} />;
}
