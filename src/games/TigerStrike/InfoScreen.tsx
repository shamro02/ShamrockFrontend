import {
  GameInfoPopup,
  InfoAccent,
  InfoCard,
  InfoControls,
  InfoGradient,
  InfoLead,
  InfoList,
  InfoMoney,
  InfoSymbol,
  type InfoStep,
  type InfoTheme,
} from "../shared/GameInfoPopup";
import type { TigerStrikeConfigResponse } from "./api";
import { SPECIES, speciesPreviewPath } from "./pixi/species";

const THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #0e5a7a 0%, #07304a 50%, #03121f 100%)",
  accent: "#fbbf24",
  titleGradient: "linear-gradient(180deg, #fffbe0 0%, #ffd23f 45%, #e08a00 100%)",
  buttonBackground: "linear-gradient(180deg, #ffe066 0%, #f5b400 50%, #d97706 100%)",
  buttonEdge: "#7c2d12",
};

const PICTURES = new Map(SPECIES.filter((s) => s.count !== 0).map((s) => [s.folder, speciesPreviewPath(s)]));

/** The creatures that are more than a normal fish (the ice's effect: TigerStrikeScene.startFreeze; how
 * often the visitors come: species.ts RARITY). */
const SPECIALS: { ids: string[]; name: string; lines: string[] }[] = [
  {
    ids: ["frozenIce"],
    name: "FROZEN ICE",
    lines: [
      "Catch it and every creature freezes in place for 10 to 15 seconds, so they are easy to aim at. A countdown shows the time left.",
      "Your shots cost the same, and the chance to catch and the pays don't change.",
      "It pays its own prize too, and it only visits from time to time.",
    ],
  },
  {
    ids: ["pot"],
    name: "TREASURE CHEST",
    lines: ["The rarest visitor. It crosses the water and leaves, so shoot it while it is there. It doesn't come in the bonus round."],
  },
  {
    ids: ["tiger1", "tiger3", "tiger2"],
    name: "TIGERS",
    lines: ["Rare visitors with a glow around them. They are fast and don't stay long."],
  },
  {
    ids: ["crab3", "crab2", "crab1"],
    name: "CRABS",
    lines: ["They visit more often than the tigers, then leave again."],
  },
  {
    ids: ["wheel"],
    name: "TREASURE WHEEL",
    lines: ["A spinning wheel that swims with the fish. Catch it for its prize."],
  },
];

/** How to play and what each creature pays. The multipliers are the server's (admins can change them). */
export function InfoScreen({
  bet,
  species,
  onClose,
}: {
  bet: number;
  species: TigerStrikeConfigResponse["species"];
  onClose: () => void;
}) {
  const creatures = species.filter((s) => PICTURES.has(s.id)).sort((a, b) => b.multiplier - a.multiplier);

  const steps: InfoStep[] = [
    {
      tab: "Pays",
      title: "WHAT EACH CATCH PAYS",
      body: (
        <>
          <InfoLead>
            A catch pays its <InfoAccent>multiplier × your bet</InfoAccent>. Amounts are for your bet of{" "}
            <InfoMoney>{bet.toFixed(2)}</InfoMoney>.
          </InfoLead>
          {creatures.length === 0 && <InfoLead>The pays couldn't be loaded. Please open the game again.</InfoLead>}
          <div className="grid grid-cols-2 gap-2 min-[560px]:grid-cols-4 sm:gap-3 lg:grid-cols-5">
            {creatures.map((s) => (
              <InfoCard key={s.id} className="flex flex-col items-center text-center">
                <InfoSymbol src={PICTURES.get(s.id)!} size={96} />
                <InfoGradient className="mt-1 text-[20px]">×{s.multiplier}</InfoGradient>
                <InfoMoney>{(s.multiplier * bet).toFixed(2)}</InfoMoney>
              </InfoCard>
            ))}
          </div>
        </>
      ),
    },
    {
      tab: "Specials",
      title: "SPECIAL CREATURES",
      body: (
        <div className="mx-auto max-w-[900px] space-y-2 sm:space-y-3">
          {SPECIALS.map(({ ids, name, lines }) => {
            const shown = creatures.filter((c) => ids.includes(c.id));
            if (shown.length === 0) return null;
            return (
              <InfoCard key={name} className="flex items-center gap-4">
                <div className="flex flex-none flex-wrap justify-center gap-2">
                  {shown.map((c) => (
                    <div key={c.id} className="flex flex-col items-center">
                      <InfoSymbol src={PICTURES.get(c.id)!} size={76} />
                      <InfoAccent>×{c.multiplier}</InfoAccent>
                    </div>
                  ))}
                </div>
                <div className="min-w-0 flex-1">
                  <InfoGradient className="text-[18px]">{name}</InfoGradient>
                  {lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>
              </InfoCard>
            );
          })}
        </div>
      ),
    },
    {
      tab: "How to play",
      title: "HOW TO PLAY",
      body: (
        <InfoList
          items={[
            <>Tap or click where you want to shoot. The gun turns there and fires.</>,
            <>
              Each shot that <InfoAccent>hits a creature</InfoAccent> costs one bet. A shot that hits nothing is given back.
            </>,
            <>Every hit has a chance to catch the creature. It doesn't get weaker with each hit.</>,
            <>Creatures with a bigger multiplier are harder to catch.</>,
            <>
              About every 5 minutes a <InfoAccent>big wave</InfoAccent> washes over the screen and the bonus round starts: fish come in
              patterns, then the other creatures one by one, all swimming from right to left. Every catch pays the same as always. Another
              wave ends it and normal play goes on. Shots still flying when a wave comes are given back.
            </>,
          ]}
        />
      ),
    },
    {
      tab: "Buttons",
      title: "BUTTONS",
      body: (
        <InfoControls
          rows={[
            ["− / +", "Lower or raise your bet per shot."],
            ["Auto", "The gun keeps firing by itself where you aim."],
            ["Lock", "The gun locks onto a creature and keeps firing at it. Tap another creature to switch to it."],
            ["Home", "Saves your game and goes back to the lobby."],
            ["Info", "Opens this page. The gun doesn't fire while it is open."],
          ]}
        />
      ),
    },
  ];

  return <GameInfoPopup label="Tiger Strike rules" theme={THEME} steps={steps} onClose={onClose} compact />;
}
