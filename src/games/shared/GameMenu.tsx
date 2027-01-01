import { CSSProperties, ReactNode, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { House, Info, Volume2, VolumeX } from "lucide-react";
import { GAME_EXIT_PATH } from "./gameExit";
import { SoundSettingsPopup, isSilent, useSoundSettings } from "./SoundSettings";

/** Colours for one game's menu, so it matches that game's own art. */
export interface GameMenuTheme {
  panel: string;
  panelBorder: string;
  /** Rim around each round button. */
  faceBorder: string;
  /** Dark outline behind the white icons. */
  iconShadow: string;
  faces: { home: string; sound: string; info: string };
}

/** Buffalo 777 — desert palette: dark wood panel, gold rim, gold / copper / red-brown buttons. */
export const BUFFALO_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(122,72,24,0.96), rgba(52,27,8,0.97))",
  panelBorder: "rgba(255,205,110,0.75)",
  faceBorder: "rgba(255,225,150,0.85)",
  iconShadow: "rgba(60,20,0,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #ffd2a8 0%, #f6893a 30%, #c4501a 65%, #6e2508 100%)",
    info: "radial-gradient(circle at 50% 28%, #f3b39a 0%, #c0502d 32%, #8a2a12 65%, #4a1206 100%)",
  },
};

/** 777 Fruity — its console's palette: dark purple deck with a gold trim, chrome rims, and the
 * console keys' orange (spin), cyan (fast) and violet (auto). */
export const FRUITY_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(58,47,82,0.97) 0%, rgba(36,27,56,0.97) 45%, rgba(20,14,34,0.98) 100%)",
  panelBorder: "rgba(255,214,120,0.8)",
  faceBorder: "rgba(230,229,238,0.9)",
  iconShadow: "rgba(20,10,40,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #ffe0b8 0%, #fb923c 30%, #ea580c 65%, #7c2d12 100%)",
    sound: "radial-gradient(circle at 50% 28%, #cffafe 0%, #22d3ee 30%, #0891b2 65%, #123c4a 100%)",
    info: "radial-gradient(circle at 50% 28%, #ede9fe 0%, #a78bfa 30%, #7c3aed 65%, #2e1065 100%)",
  },
};

/** Cash Machine — its control bar's deep maroon with pink-gold trim, plus the reels' money green. */
export const CASH_MACHINE_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(110,10,48,0.97) 0%, rgba(65,1,23,0.97) 50%, rgba(30,0,10,0.98) 100%)",
  panelBorder: "rgba(255,210,234,0.8)",
  faceBorder: "rgba(255,226,240,0.9)",
  iconShadow: "rgba(40,0,15,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #d1fae5 0%, #34d399 30%, #059669 65%, #064e3b 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd2ea 0%, #f472b6 30%, #be185d 65%, #500724 100%)",
  },
};

/** President 47 — the frame's deep red with its blue / gold title colours. */
export const PRESIDENT47_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(122,18,54,0.97) 0%, rgba(77,10,38,0.97) 50%, rgba(30,4,16,0.98) 100%)",
  panelBorder: "rgba(255,210,63,0.85)",
  faceBorder: "rgba(255,235,170,0.9)",
  iconShadow: "rgba(40,0,15,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #dbeafe 0%, #60a5fa 30%, #1d4ed8 65%, #172554 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd2da 0%, #f43f5e 30%, #be123c 65%, #4c0519 100%)",
  },
};

/** Crazy 7 — the frame's neon blue with magenta and gold faces. */
export const CRAZY7_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(30,58,170,0.97) 0%, rgba(18,28,110,0.97) 50%, rgba(8,10,50,0.98) 100%)",
  panelBorder: "rgba(103,232,249,0.85)",
  faceBorder: "rgba(220,240,255,0.9)",
  iconShadow: "rgba(5,10,40,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #cffafe 0%, #22d3ee 30%, #0e7490 65%, #083344 100%)",
    info: "radial-gradient(circle at 50% 28%, #fbd0ff 0%, #e879f9 30%, #a21caf 65%, #4a044e 100%)",
  },
};

/** Gold Bar 7s — the frame's deep red with gold faces. */
export const GOLD_BAR_7S_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(160,20,12,0.97) 0%, rgba(100,8,4,0.97) 50%, rgba(40,2,1,0.98) 100%)",
  panelBorder: "rgba(255,210,63,0.9)",
  faceBorder: "rgba(255,240,190,0.9)",
  iconShadow: "rgba(40,0,0,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #f1f5f9 0%, #cbd5e1 30%, #64748b 65%, #1e293b 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd2c4 0%, #f05a3c 30%, #b91c1c 65%, #450a0a 100%)",
  },
};

/** Pancnck's Gold — the frame's wood with clover-green and gold faces. */
export const PANCNCKS_GOLD_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(150,92,38,0.97) 0%, rgba(98,56,20,0.97) 50%, rgba(46,24,8,0.98) 100%)",
  panelBorder: "rgba(255,210,63,0.9)",
  faceBorder: "rgba(255,240,190,0.9)",
  iconShadow: "rgba(20,10,0,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #d9fbe0 0%, #4ade80 30%, #15803d 65%, #052e16 100%)",
    info: "radial-gradient(circle at 50% 28%, #e0f2fe 0%, #38bdf8 30%, #0369a1 65%, #082f49 100%)",
  },
};

/** 5x Rewind — the reels' magenta-to-gold frame colours on the control bar's deep maroon. */
export const FIVE_X_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(110,15,70,0.97) 0%, rgba(65,1,23,0.97) 50%, rgba(25,0,10,0.98) 100%)",
  panelBorder: "rgba(252,211,77,0.8)",
  faceBorder: "rgba(255,226,240,0.9)",
  iconShadow: "rgba(40,0,15,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1c2 0%, #fcd34d 30%, #ea580c 65%, #7c2d12 100%)",
    sound: "radial-gradient(circle at 50% 28%, #fce7f3 0%, #f472b6 30%, #be185d 65%, #500724 100%)",
    info: "radial-gradient(circle at 50% 28%, #ede9fe 0%, #a78bfa 30%, #7c3aed 65%, #2e1065 100%)",
  },
};

/** 7 Crystal Clover — the cabinet's emerald glass and gold frame trim. */
export const CRYSTAL_CLOVER_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(6,78,59,0.97) 0%, rgba(2,44,34,0.97) 50%, rgba(1,20,15,0.98) 100%)",
  panelBorder: "rgba(252,211,77,0.8)",
  faceBorder: "rgba(236,253,245,0.9)",
  iconShadow: "rgba(2,30,20,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #fcd34d 30%, #d97706 65%, #78350f 100%)",
    sound: "radial-gradient(circle at 50% 28%, #d1fae5 0%, #34d399 30%, #059669 65%, #064e3b 100%)",
    info: "radial-gradient(circle at 50% 28%, #cffafe 0%, #22d3ee 30%, #0891b2 65%, #123c4a 100%)",
  },
};

/** Hexa Keno — its felt-green table with the cabinet's orange trim and purple rules screen. */
export const HEXA_KENO_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(33,107,17,0.96) 0%, rgba(9,56,9,0.97) 55%, rgba(0,20,0,0.98) 100%)",
  panelBorder: "rgba(255,191,71,0.8)",
  faceBorder: "rgba(255,241,194,0.9)",
  iconShadow: "rgba(10,30,0,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #ffe0b8 0%, #ff9f1c 30%, #e06a00 65%, #7a3200 100%)",
    sound: "radial-gradient(circle at 50% 28%, #ecfccb 0%, #84cc16 30%, #3f8a0c 65%, #1a3d05 100%)",
    info: "radial-gradient(circle at 50% 28%, #ede9fe 0%, #8b5cf6 30%, #5b21b6 65%, #1a1035 100%)",
  },
};

/** Super Keno Balls — dark gold metal cabinet with its sky-blue accents. */
export const SUPER_KENO_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(60,45,10,0.97) 0%, rgba(36,26,0,0.97) 45%, rgba(10,8,0,0.98) 100%)",
  panelBorder: "rgba(253,224,71,0.8)",
  faceBorder: "rgba(254,249,195,0.9)",
  iconShadow: "rgba(5,10,18,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fef9c3 0%, #fde047 30%, #f59e0b 65%, #78350f 100%)",
    sound: "radial-gradient(circle at 50% 28%, #e0f2fe 0%, #38bdf8 30%, #0369a1 65%, #0c2a4a 100%)",
    info: "radial-gradient(circle at 50% 28%, #fecaca 0%, #f87171 30%, #b91c1c 65%, #450a0a 100%)",
  },
};

/** SuperNova Keno — its hot pink console with the fiery orange frame and the menu tab's blue. */
export const SUPERNOVA_KENO_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(160,24,80,0.97) 0%, rgba(92,7,40,0.97) 50%, rgba(36,2,16,0.98) 100%)",
  panelBorder: "rgba(255,178,74,0.85)",
  faceBorder: "rgba(255,236,200,0.9)",
  iconShadow: "rgba(40,2,16,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff3b0 0%, #ffd24a 30%, #ff7a12 65%, #7a2a00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #e0e4ff 0%, #7c83f5 30%, #3b3fc4 65%, #16184f 100%)",
    info: "radial-gradient(circle at 50% 28%, #ecfccb 0%, #a3e635 30%, #3f9a16 65%, #14420a 100%)",
  },
};

/** Ultimate Keno — its deep navy with the pulse cyan trim and the cards' yellow and pink. */
export const ULTIMATE_KENO_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(38,44,72,0.97) 0%, rgba(22,24,52,0.97) 50%, rgba(10,10,28,0.98) 100%)",
  panelBorder: "rgba(47,211,255,0.85)",
  faceBorder: "rgba(224,246,255,0.9)",
  iconShadow: "rgba(8,8,30,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff7c2 0%, #ffd600 30%, #c79a00 65%, #5c4600 100%)",
    sound: "radial-gradient(circle at 50% 28%, #cffafe 0%, #2fd3ff 30%, #0e7ba8 65%, #0b2f4a 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd2ea 0%, #ff4fa3 30%, #b3126a 65%, #4a0428 100%)",
  },
};

/** Golden Dragon — its royal-blue control bar with gold trim and the lanterns' amber and red. */
export const GOLDEN_DRAGON_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(19,52,92,0.97) 0%, rgba(11,37,69,0.97) 50%, rgba(4,16,36,0.98) 100%)",
  panelBorder: "rgba(212,160,55,0.9)",
  faceBorder: "rgba(255,236,190,0.9)",
  iconShadow: "rgba(4,16,36,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #f5b742 30%, #c07a10 65%, #6b3f05 100%)",
    sound: "radial-gradient(circle at 50% 28%, #d6e8ff 0%, #4f93e6 30%, #1d4f9e 65%, #0b2545 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd0c4 0%, #e0432f 30%, #a01616 65%, #450808 100%)",
  },
};

/** Hot 7 — its flames: ember red with gold trim. */
export const HOT7_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(92,18,12,0.97) 0%, rgba(58,8,8,0.97) 50%, rgba(24,3,5,0.98) 100%)",
  panelBorder: "rgba(255,200,58,0.9)",
  faceBorder: "rgba(255,236,190,0.9)",
  iconShadow: "rgba(36,4,4,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffb41a 30%, #d2560a 65%, #6b1c05 100%)",
    sound: "radial-gradient(circle at 50% 28%, #ead6ff 0%, #a45bff 30%, #5a1fa8 65%, #260a4d 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd0c4 0%, #e0432f 30%, #a01616 65%, #450808 100%)",
  },
};

/** Milky Moolah — the farm's fence brown with gold trim, sky-blue and grass-green faces. */
export const MILKY_MOOLAH_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(124,66,26,0.97) 0%, rgba(84,42,16,0.97) 50%, rgba(40,18,6,0.98) 100%)",
  panelBorder: "rgba(255,210,80,0.9)",
  faceBorder: "rgba(255,240,200,0.9)",
  iconShadow: "rgba(40,18,6,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #dff1ff 0%, #4fb0f5 30%, #1c74cf 65%, #0b3563 100%)",
    info: "radial-gradient(circle at 50% 28%, #efffc4 0%, #a7d51c 30%, #4f9f12 65%, #1f4a08 100%)",
  },
};

/** Luck Shamrock — the reel frame's forest green with gold trim, gold / rainbow-blue / clover faces. */
export const LUCK_SHAMROCK_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(31,110,46,0.97) 0%, rgba(14,66,28,0.97) 50%, rgba(4,28,12,0.98) 100%)",
  panelBorder: "rgba(255,210,80,0.9)",
  faceBorder: "rgba(246,255,214,0.9)",
  iconShadow: "rgba(4,28,12,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #dff1ff 0%, #4fb0f5 30%, #1c74cf 65%, #0b3563 100%)",
    info: "radial-gradient(circle at 50% 28%, #e9ffc4 0%, #7ddb3a 30%, #2b9422 65%, #0b430f 100%)",
  },
};

/** Lucky 777 — the reel frame's royal blue with gold trim, gold / blue / red-seven faces. */
export const LUCKY_777_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(28,74,156,0.97) 0%, rgba(16,31,99,0.97) 50%, rgba(7,10,36,0.98) 100%)",
  panelBorder: "rgba(255,210,80,0.9)",
  faceBorder: "rgba(220,238,255,0.9)",
  iconShadow: "rgba(7,10,36,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fffce0 0%, #ffd23f 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #d9efff 0%, #4fb0ff 30%, #1a5be0 65%, #0a1c6c 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd0c4 0%, #ff4a2e 30%, #c40a14 65%, #5c0008 100%)",
  },
};

/** Shamrock Spin — the cabinet's shamrock green with its gold trim (same as its info screen). */
export const SHAMROCK_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(19,107,63,0.97) 0%, rgba(11,61,36,0.97) 50%, rgba(4,23,13,0.98) 100%)",
  panelBorder: "rgba(232,193,90,0.85)",
  faceBorder: "rgba(255,247,194,0.9)",
  iconShadow: "rgba(4,23,13,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff7c2 0%, #e8c15a 30%, #b7791f 65%, #78350f 100%)",
    sound: "radial-gradient(circle at 50% 28%, #dcfce7 0%, #4ade80 30%, #15803d 65%, #052e16 100%)",
    info: "radial-gradient(circle at 50% 28%, #fef9c3 0%, #facc15 30%, #a16207 65%, #422006 100%)",
  },
};

/** Mega 10X Pay — its control bar's charcoal with the gold trim, chrome rims, and the spin key's green. */
export const MEGA10X_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(38,38,38,0.97) 0%, rgba(23,23,23,0.97) 50%, rgba(10,10,10,0.98) 100%)",
  panelBorder: "rgba(251,191,36,0.8)",
  faceBorder: "rgba(229,229,229,0.9)",
  iconShadow: "rgba(10,10,10,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fef3c7 0%, #fbbf24 30%, #d97706 65%, #78350f 100%)",
    sound: "radial-gradient(circle at 50% 28%, #ecfccb 0%, #84cc16 30%, #15803d 65%, #052e16 100%)",
    info: "radial-gradient(circle at 50% 28%, #fecaca 0%, #f87171 30%, #b91c1c 65%, #450a0a 100%)",
  },
};

/** Life of Luxury — its deep navy backdrop with the title banner's gold. */
export const LIFE_OF_LUXURY_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(20,52,88,0.97) 0%, rgba(10,30,56,0.97) 50%, rgba(4,14,30,0.98) 100%)",
  panelBorder: "rgba(242,193,78,0.85)",
  faceBorder: "rgba(255,242,176,0.9)",
  iconShadow: "rgba(4,14,30,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff2b0 0%, #f2c14e 30%, #c8890f 65%, #8a5a00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #e0f2fe 0%, #38bdf8 30%, #0369a1 65%, #0c2a4a 100%)",
    info: "radial-gradient(circle at 50% 28%, #fef3c7 0%, #f59e0b 30%, #b45309 65%, #451a03 100%)",
  },
};

/** The Finer Thing — the cabinet's purple buttons and gold trim. */
export const FINER_THING_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(76,29,149,0.97) 0%, rgba(46,16,101,0.97) 50%, rgba(20,6,46,0.98) 100%)",
  panelBorder: "rgba(252,211,77,0.85)",
  faceBorder: "rgba(255,240,190,0.9)",
  iconShadow: "rgba(20,6,46,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #fcd34d 30%, #d97706 65%, #78350f 100%)",
    sound: "radial-gradient(circle at 50% 28%, #ede9fe 0%, #a78bfa 30%, #7c3aed 65%, #2e1065 100%)",
    info: "radial-gradient(circle at 50% 28%, #e0f2fe 0%, #38bdf8 30%, #0369a1 65%, #082f49 100%)",
  },
};

/** Crazy 777 — the reels' deep red with gold faces. */
export const CRAZY777_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(127,29,29,0.97) 0%, rgba(80,10,10,0.97) 50%, rgba(30,2,2,0.98) 100%)",
  panelBorder: "rgba(252,211,77,0.85)",
  faceBorder: "rgba(255,240,190,0.9)",
  iconShadow: "rgba(40,0,0,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #f1f5f9 0%, #cbd5e1 30%, #64748b 65%, #1e293b 100%)",
    info: "radial-gradient(circle at 50% 28%, #ffd2c4 0%, #f05a3c 30%, #b91c1c 65%, #450a0a 100%)",
  },
};

/** Vegas Hits — the control bar's maroon with chili red and gold. */
export const VEGAS_HITS_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(110,10,40,0.97) 0%, rgba(65,1,23,0.97) 50%, rgba(25,0,8,0.98) 100%)",
  panelBorder: "rgba(252,165,165,0.8)",
  faceBorder: "rgba(255,226,226,0.9)",
  iconShadow: "rgba(40,0,10,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #ffc93c 30%, #e08a00 65%, #8a4b00 100%)",
    sound: "radial-gradient(circle at 50% 28%, #ffedd5 0%, #fb923c 30%, #c2410c 65%, #431407 100%)",
    info: "radial-gradient(circle at 50% 28%, #fecaca 0%, #f87171 30%, #b91c1c 65%, #450a0a 100%)",
  },
};

/** Gems Deluxe — the cabinet's sapphire blue with gold and gem-violet faces. */
export const GEMS_DELUXE_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(30,58,138,0.97) 0%, rgba(23,37,84,0.97) 50%, rgba(8,14,40,0.98) 100%)",
  panelBorder: "rgba(252,211,77,0.85)",
  faceBorder: "rgba(224,231,255,0.9)",
  iconShadow: "rgba(8,14,40,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff1b0 0%, #fcd34d 30%, #d97706 65%, #78350f 100%)",
    sound: "radial-gradient(circle at 50% 28%, #cffafe 0%, #22d3ee 30%, #0891b2 65%, #123c4a 100%)",
    info: "radial-gradient(circle at 50% 28%, #f5d0fe 0%, #c084fc 30%, #7e22ce 65%, #3b0764 100%)",
  },
};

/** Top Dollar — money green with gold, like the reference menu. */
export const TOP_DOLLAR_MENU_THEME: GameMenuTheme = {
  panel: "linear-gradient(180deg, rgba(22,101,52,0.97) 0%, rgba(20,61,36,0.97) 50%, rgba(5,25,13,0.98) 100%)",
  panelBorder: "rgba(232,193,90,0.85)",
  faceBorder: "rgba(255,247,194,0.9)",
  iconShadow: "rgba(5,25,13,0.9)",
  faces: {
    home: "radial-gradient(circle at 50% 28%, #fff7c2 0%, #e8c15a 30%, #b7791f 65%, #78350f 100%)",
    sound: "radial-gradient(circle at 50% 28%, #f1f5f9 0%, #cbd5e1 30%, #64748b 65%, #1e293b 100%)",
    info: "radial-gradient(circle at 50% 28%, #fef9c3 0%, #facc15 30%, #a16207 65%, #422006 100%)",
  },
};

interface GameMenuProps {
  theme: GameMenuTheme;
  /** No longer used — the sound button opens the shared sound settings popup (see
   * SoundSettings.tsx) and its icon follows those settings. Kept so existing callers still compile. */
  muted: boolean;
  onToggleSound: () => void;
  onInfo: () => void;
  onClose: () => void;
  /** Position of the menu panel, in the game's design pixels. */
  style: CSSProperties;
  /** Hide the Home button — for games that already have their own EXIT button. */
  hideHome?: boolean;
  /** Hide the sound button — for games whose control bar already has its own sound key. */
  hideSound?: boolean;
  /** Shrinks/grows the whole menu — for games whose design canvas is smaller than the usual
   * 1920x1080, so the buttons come out the same on-screen size as in the other games. */
  scale?: number;
}

/** How long after opening the menu ignores taps on its backdrop (see GameMenu). Covers a slow
 *  phone tap's finger-lift; far shorter than anyone reaching to close it on purpose. */
const OPEN_GRACE_MS = 700;

/** Pop-up menu opened from a game's menu button: Home, sound settings and game info, stacked in a
 * tall pill. Tapping anywhere outside it closes it. Render it inside the game's scaled card. */
export function GameMenu({ theme, onInfo, onClose, style, hideHome = false, hideSound = false, scale = 1 }: GameMenuProps) {
  const muted = isSilent(useSoundSettings());
  const [soundOpen, setSoundOpen] = useState(false);
  // On a phone the Menu key opens this the instant the finger lands; the same tap's `click` then
  // arrives when the finger lifts — on this backdrop when it covers the key (e.g. 5x Rewind) — and
  // would shut the menu at once, so only a long press (no click) kept it open. Ignore backdrop
  // clicks for a moment after opening; a real "tap outside to close" comes later than that.
  const openedAt = useRef(performance.now());
  const closeFromBackdrop = () => {
    if (performance.now() - openedAt.current < OPEN_GRACE_MS) return;
    onClose();
  };
  return (
    <>
      {soundOpen && <SoundSettingsPopup onClose={() => setSoundOpen(false)} />}
      <div className="absolute inset-0 z-20" onClick={closeFromBackdrop} aria-hidden />
      <div
        className="absolute z-30"
        style={{ ...style, transform: scale !== 1 ? `scale(${scale})` : undefined, transformOrigin: "bottom left" }}
      >
      <div
        className="flex flex-col items-center gap-5 rounded-full border-[3px] px-3 py-5"
        style={{
          background: theme.panel,
          borderColor: theme.panelBorder,
          boxShadow: "inset 0 2px 4px rgba(255,255,255,0.18), inset 0 -4px 8px rgba(0,0,0,0.45), 0 8px 24px rgba(0,0,0,0.6)",
          transformOrigin: "bottom center",
          animation: "gameMenuIn 220ms cubic-bezier(0.34, 1.56, 0.64, 1)",
        }}
        role="menu"
      >
        <style>{`@keyframes gameMenuIn { from { transform: scale(0.6) translateY(30px); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>

        {!hideHome && (
          <Link to={GAME_EXIT_PATH} aria-label="Home" role="menuitem">
            <MenuFace theme={theme} face={theme.faces.home}>
              <House size={34} strokeWidth={2.6} />
            </MenuFace>
          </Link>
        )}

        {!hideSound && (
          <button type="button" onClick={() => setSoundOpen(true)} aria-label="Sound settings" role="menuitem">
            <MenuFace theme={theme} face={theme.faces.sound} dimmed={muted}>
              {muted ? <VolumeX size={34} strokeWidth={2.6} /> : <Volume2 size={34} strokeWidth={2.6} />}
            </MenuFace>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onClose();
            onInfo();
          }}
          aria-label="Game rules and information"
          role="menuitem"
        >
          <MenuFace theme={theme} face={theme.faces.info}>
            <Info size={34} strokeWidth={2.6} />
          </MenuFace>
        </button>
      </div>
      </div>
    </>
  );
}

function MenuFace({
  theme,
  face,
  dimmed = false,
  children,
}: {
  theme: GameMenuTheme;
  face: string;
  dimmed?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className="relative flex h-[68px] w-[68px] items-center justify-center rounded-full text-white transition-transform duration-100 ease-out active:scale-90"
      style={{
        background: face,
        border: `2px solid ${theme.faceBorder}`,
        boxShadow: "inset 0 -5px 8px rgba(0,0,0,0.35), 0 3px 6px rgba(0,0,0,0.55)",
        filter: dimmed ? "grayscale(0.7) brightness(0.8)" : undefined,
      }}
    >
      {/* Glossy highlight across the top of the button. */}
      <span
        className="pointer-events-none absolute left-1/2 top-[5px] h-[26px] w-[48px] -translate-x-1/2 rounded-full"
        style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.55), rgba(255,255,255,0))" }}
      />
      <span className="relative" style={{ filter: `drop-shadow(0 2px 1px ${theme.iconShadow})` }}>
        {children}
      </span>
    </span>
  );
}
