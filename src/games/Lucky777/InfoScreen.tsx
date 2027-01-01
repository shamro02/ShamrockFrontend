import { GameInfoPopup, InfoAccent, InfoBigWins, InfoCard, InfoControls, InfoGradient, InfoLead, InfoList, InfoMoney, InfoPaylineDiagram, InfoSymbol, type InfoStep, type InfoTheme } from "../shared/GameInfoPopup";
import { symbolUrl } from "./client/files";
import { money } from "./client/game";
import { BIG_WIN_X } from "./client/winShow";
import { LINES, PAYLINES, SAFE_LOSS, SYMBOL_IDS, SYMBOL_NAMES, lineWin, type ReelStop } from "./math";

const THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #1c4a9c 0%, #101f63 50%, #070a24 100%)",
  accent: "#ffd23f",
  titleGradient: "linear-gradient(180deg, #fffce0 0%, #ffe25e 45%, #f08a00 100%)",
  buttonBackground: "linear-gradient(180deg, #ff8a6e 0%, #ee1414 50%, #a3000e 100%)",
  buttonEdge: "#4a0006",
  titleFont: "'Lilita One', Arial Black, Arial, sans-serif",
};

const BEST = "WILD";
const OTHERS = SYMBOL_IDS.filter((id) => id !== BEST);

/** One reel as it stops: its whole symbols lit, the halves cut off by the window. */
function StopPicture({ stop: { staggered, symbols } }: { stop: ReelStop }) {
  return (
    <div className="relative mx-auto h-[132px] w-[92px] overflow-hidden rounded-lg border-2 border-sky-400/70 bg-black/60">
      {symbols.map((id, i) => {
        const half = staggered && i !== 1;
        return <img key={i} src={symbolUrl(id)} alt="" draggable={false} className="absolute left-1.5 h-[62px] w-[76px] object-contain" style={{ top: 2 + (i - (staggered ? 0.5 : 0)) * 64, opacity: half ? 0.35 : 1 }} />;
      })}
    </div>
  );
}

/** Rules and pays at the player's bet, in the popup the other slots use. Every number comes from math.ts. */
export function InfoScreen({ bet, onClose }: { bet: number; onClose: () => void }) {
  const steps: InfoStep[] = [
    {
      tab: "Pays",
      title: "PAYTABLE",
      body: (
        <>
          <InfoLead>
            Land <InfoAccent>3 of the same symbol</InfoAccent> on a line. Amounts are for your bet of <InfoMoney>{money(bet)}</InfoMoney>.
          </InfoLead>
          <InfoCard className="mx-auto mb-3 flex max-w-[820px] items-center gap-4">
            <InfoSymbol src={symbolUrl(BEST)} alt={SYMBOL_NAMES[BEST]} size={104} />
            <div className="min-w-0 flex-1">
              <InfoGradient>{SYMBOL_NAMES[BEST]}</InfoGradient>
              <p>
                Stands in for <InfoAccent>every 7 and every BAR</InfoAccent>. Three of them on a line pay the top prize.
              </p>
            </div>
            <span className="text-[20px]">
              <InfoMoney>{money(lineWin(BEST, bet))}</InfoMoney>
            </span>
          </InfoCard>
          <div className="mx-auto mb-4 grid max-w-[820px] grid-cols-2 gap-2 sm:gap-3 min-[560px]:grid-cols-3">
            {OTHERS.map((id) => (
              <InfoCard key={id} className="flex items-center gap-3">
                <InfoSymbol src={symbolUrl(id)} size={64} />
                <div className="min-w-0 flex-1">
                  <InfoGradient>{SYMBOL_NAMES[id]}</InfoGradient>
                  <div>
                    <InfoMoney>{money(lineWin(id, bet))}</InfoMoney>
                  </div>
                </div>
              </InfoCard>
            ))}
          </div>
          <InfoList items={["Wins on different lines are added together.", "Each line's win is rounded to the nearest cent."]} />
          <InfoBigWins rows={[{ name: "BIG WIN", text: `${BIG_WIN_X}× your bet or more` }]} />
        </>
      ),
    },
    {
      tab: "Reels",
      title: "HOW THE REELS STOP",
      body: (
        <>
          <InfoLead>Each reel stops in one of two ways. Only whole symbols count for a line.</InfoLead>
          <div className="mx-auto mb-4 grid max-w-[620px] grid-cols-2 gap-2 sm:gap-3">
            <InfoCard className="text-center">
              <StopPicture stop={SAFE_LOSS[0]} />
              <InfoGradient>Two symbols</InfoGradient>
              <p>Whole symbols in the top and bottom rows.</p>
            </InfoCard>
            <InfoCard className="text-center">
              <StopPicture stop={SAFE_LOSS[1]} />
              <InfoGradient>One symbol</InfoGradient>
              <p>A whole symbol in the middle row. The halves above and below it don't pay.</p>
            </InfoCard>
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
            All {LINES} lines are always active. Your bet covers all of them.
          </InfoLead>
          <div className="mx-auto grid max-w-[820px] grid-cols-3 gap-2 sm:gap-3 min-[560px]:grid-cols-5">
            {PAYLINES.map((rows, i) => (
              <InfoPaylineDiagram key={i} number={i + 1} line={rows} />
            ))}
          </div>
        </>
      ),
    },
    {
      tab: "Controls",
      title: "CONTROLS",
      body: (
        <InfoControls
          rows={[
            ["Spin", "Spins the reels at the current bet. Press it again to stop them sooner."],
            ["− / +", "Lower or raise your bet."],
            ["Turbo", "Spins the reels faster. It doesn't change the odds or pays."],
            ["Auto", "Keeps spinning until you press it again or your balance runs out."],
            ["☰ Menu", "Opens the menu: Home (back to the lobby), Sound settings, and Info (this screen)."],
          ]}
        />
      ),
    },
  ];

  return <GameInfoPopup label="Lucky 777 rules" theme={THEME} compact steps={steps} onClose={onClose} />;
}
