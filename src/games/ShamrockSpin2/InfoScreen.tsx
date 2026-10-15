import { useState } from "react";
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
  InfoTheme,
  fmtMoney,
} from "../shared/GameInfoPopup";
import { SlotSymbol, TierKey, WinRuleId, getShamrockRtpConfig } from "./api";

const ASSET_BASE = "/symbols/shamrockSpin";

/** Same green + gold as the cabinet's control bar (tailwind `cabinet.*`). */
const THEME: InfoTheme = {
  background: "radial-gradient(ellipse at 50% 0%, #136b3f 0%, #0b3d24 50%, #04170d 100%)",
  accent: "#e8c15a",
  titleGradient: "linear-gradient(180deg, #fff7c2 0%, #e8c15a 50%, #b7791f 100%)",
  buttonBackground: "linear-gradient(180deg, #fde68a 0%, #e8c15a 55%, #b7791f 100%)",
  buttonEdge: "#78350f",
  buttonText: "#1c1917",
};

const SYMBOL_FILES: Record<SlotSymbol, string> = {
  SHAMROCK_WILD: "Shamrock Spin.webp",
  SHAMROCK_1: "Shamrock Spin 1.webp",
  SHAMROCK_2: "Shamrock Spin 2.webp",
  SHAMROCK_3: "Shamrock Spin 3.webp",
  SHAMROCK_4: "Shamrock Spin 4.webp",
  GREEN_SEVEN: "Green 7.webp",
  ORANGE_SEVEN: "Orange 7.webp",
  YELLOW_SEVEN: "Yellow 7.webp",
  TRIPLE_BAR: "BAR BAR BAR.webp",
  DOUBLE_BAR: "BAR BAR.webp",
  SINGLE_BAR: "BAR.webp",
};
const img = (s: SlotSymbol) => `${ASSET_BASE}/${encodeURIComponent(SYMBOL_FILES[s])}`;

const RULES: { id: WinRuleId; name: string; icons: SlotSymbol[] }[] = [
  { id: "WILD_JACKPOT", name: "3 Shamrock Spin", icons: ["SHAMROCK_WILD", "SHAMROCK_WILD", "SHAMROCK_WILD"] },
  { id: "GREEN_SEVEN", name: "3 Green 7s", icons: ["GREEN_SEVEN", "GREEN_SEVEN", "GREEN_SEVEN"] },
  { id: "ORANGE_SEVEN", name: "3 Orange 7s", icons: ["ORANGE_SEVEN", "ORANGE_SEVEN", "ORANGE_SEVEN"] },
  { id: "YELLOW_SEVEN", name: "3 Yellow 7s", icons: ["YELLOW_SEVEN", "YELLOW_SEVEN", "YELLOW_SEVEN"] },
  { id: "TRIPLE_BAR", name: "3 Triple Bars", icons: ["TRIPLE_BAR", "TRIPLE_BAR", "TRIPLE_BAR"] },
  { id: "ANY_SEVENS", name: "Any 3 Sevens", icons: ["GREEN_SEVEN", "ORANGE_SEVEN", "YELLOW_SEVEN"] },
  { id: "SINGLE_BAR", name: "3 Single Bars", icons: ["SINGLE_BAR", "SINGLE_BAR", "SINGLE_BAR"] },
  { id: "ANY_BARS", name: "Any 3 Bars", icons: ["SINGLE_BAR", "DOUBLE_BAR", "TRIPLE_BAR"] },
  { id: "TWO_WILDS", name: "2 Wilds + any", icons: ["SHAMROCK_WILD", "SHAMROCK_WILD"] },
  { id: "ONE_WILD", name: "1 Wild + any + any", icons: ["SHAMROCK_WILD"] },
];

export function InfoScreen({ bet, maxTotalFreeSpins, onClose }: { bet: number; maxTotalFreeSpins: number; onClose: () => void }) {
  // Read fresh on open so the popup always reflects the admin's live RTP config.
  const [config] = useState(() => getShamrockRtpConfig());
  const tierFor = (id: WinRuleId) => {
    const key: TierKey | undefined = config.ruleTierMap[id];
    return config.tiers.find((t) => t.key === key);
  };
  const basePay = (id: WinRuleId) => tierFor(id)?.payoutMultiplier ?? 0;
  const freePay = (id: WinRuleId) => {
    const t = tierFor(id);
    return t?.freeSpinPayoutMultiplier ?? t?.payoutMultiplier ?? 0;
  };

  const steps = [
    {
      tab: "Paytable",
      title: "PAYTABLE",
      body: (
        <>
          <InfoLead>
            Land a winning combination on the payline. Amounts are for your current bet of <InfoMoney>{fmtMoney(bet)}</InfoMoney>, in the base
            game and during <InfoAccent>free spins</InfoAccent>.
          </InfoLead>
          <InfoCard className="!p-0">
            <table className="w-full text-[15px]">
              <thead>
                <tr className="text-left text-[13px] uppercase tracking-wide" style={{ color: THEME.accent }}>
                  <th className="px-4 py-2">Combination</th>
                  <th className="px-4 py-2 text-right">Pays</th>
                  <th className="px-4 py-2 text-right">Free spins</th>
                </tr>
              </thead>
              <tbody>
                {RULES.map((r) => (
                  <tr key={r.id} className="border-t border-white/10">
                    <td className="px-4 py-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex w-[150px] flex-none items-center gap-1">
                          {r.icons.map((s, i) => (
                            <InfoSymbol key={i} src={img(s)} alt={i === 0 ? r.name : ""} size={44} tile />
                          ))}
                        </div>
                        <InfoGradient className="text-[16px]">{r.name}</InfoGradient>
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right">
                      <InfoMoney>{fmtMoney(basePay(r.id) * bet)}</InfoMoney>
                      <div className="text-[12px] text-white/50">{basePay(r.id)}x</div>
                    </td>
                    <td className="px-4 py-2 text-right">
                      <b className="tabular-nums text-amber-300">{fmtMoney(freePay(r.id) * bet)}</b>
                      <div className="text-[12px] text-white/50">{freePay(r.id)}x</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </InfoCard>
        </>
      ),
    },
    {
      tab: "Wilds",
      title: "SHAMROCK WILDS",
      body: (
        <div className="flex flex-col items-center gap-5">
          <div className="flex flex-wrap items-center justify-center gap-3">
            {(["SHAMROCK_WILD", "SHAMROCK_1", "SHAMROCK_2", "SHAMROCK_3", "SHAMROCK_4"] as SlotSymbol[]).map((s) => (
              <InfoSymbol key={s} src={img(s)} alt="Shamrock Spin wild" size={92} tile />
            ))}
          </div>
          <InfoList
            items={[
              <>
                Every <InfoAccent>Shamrock Spin</InfoAccent> symbol, plain or numbered, is <InfoAccent>wild</InfoAccent>.
              </>,
              <>Wilds substitute for any Seven or BAR to complete a winning line.</>,
              <>
                Wilds also pay on their own: 1 Wild on the line pays <InfoMoney>{basePay("ONE_WILD")}x</InfoMoney>, 2 Wilds pay{" "}
                <InfoMoney>{basePay("TWO_WILDS")}x</InfoMoney>.
              </>,
              <>
                Line up <InfoAccent>3 Shamrock Spin</InfoAccent> symbols for the top prize: <InfoMoney>{basePay("WILD_JACKPOT")}x</InfoMoney> your bet,
                or <InfoMoney>{freePay("WILD_JACKPOT")}x</InfoMoney> during free spins.
              </>,
            ]}
          />
        </div>
      ),
    },
    {
      tab: "Free Spins",
      title: "FREE SPINS",
      body: (
        <div className="flex flex-col items-center">
          <div className="mb-5 flex flex-wrap items-center justify-center gap-3 rounded-2xl border-2 px-6 py-3" style={{ borderColor: THEME.accent }}>
            <InfoSymbol src={img("SHAMROCK_3")} alt="" size={84} tile />
            <InfoGradient className="text-[30px]">= {config.freeSpinsGranted} FREE SPINS</InfoGradient>
          </div>
          <InfoList
            items={[
              <>
                Any paid spin can award <InfoAccent>{config.freeSpinsGranted} free spins</InfoAccent>; a celebration banner announces it.
              </>,
              <>Free spins play automatically at your current bet and cost nothing.</>,
              <>
                Wins during free spins use the <InfoAccent>Free spins</InfoAccent> column of the paytable, so the top prize pays even more.
              </>,
              <>Free spins can't be won again during free spins.</>,
              <>
                You can hold at most <InfoAccent>{maxTotalFreeSpins} free spins</InfoAccent> in one round.
              </>,
              <>Auto play pauses during the round; your free spins total is shown when it ends.</>,
            ]}
          />
        </div>
      ),
    },
    {
      tab: "Controls",
      title: "HOW TO PLAY",
      body: (
        <InfoControls
          rows={[
            ["Spin", "Spin the reels at the current bet."],
            ["◀ / ▶", "Lower or raise your bet."],
            ["Auto", "Keeps spinning until you press it again or your balance runs out."],
            ["?", "Opens this screen."],
            ["Sound", "Mutes or unmutes the game."],
            ["Home", "Back to the lobby."],
          ]}
        />
      ),
    },
  ];

  return <GameInfoPopup label="Shamrock Spin rules" theme={THEME} steps={steps} onClose={onClose} />;
}
