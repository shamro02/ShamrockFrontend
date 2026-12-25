// Types for the game client (src/index.js) and the rules engine (src/engine/index.js).

export interface CardBonus {
  /** The NEXT GAME multiplier: 1 (no bonus) with 1-3 cards; 2/3/4/5 for cards A-D when all 4 cards play. */
  multiplier: number;
  /** It only applies at this bet per card... */
  betPerCard: number;
  /** ...and with this many numbers on the card. */
  pickCount: number;
}

/** What the game asks the host to play. */
export interface RoundRequest {
  /** Bet on each card in play, in minor units (e.g. cents). */
  betPerCard: number;
  /** betPerCard x cards in play. The host charges this. */
  totalBet: number;
  /** One entry per card slot (A, B, C, D); null = not in play. */
  cards: Array<{ numbers: number[] } | null>;
}

export interface CardResult {
  index: number;
  playing: boolean;
  numbers: number[];
  /** The card's numbers that were drawn. */
  hits: number[];
  hitCount: number;
  /** Pay-table entry, in multiples of the bet, before the multiplier. */
  pay: number;
  /** The card's bonus level this round: 2, or 2/3/4/5 for cards A-D when all 4 cards play (0 if not playing). */
  bonusLevel: number;
  /** Multiplier applied this round (1, or bonusLevel with a NEXT GAME bonus). */
  multiplier: number;
  baseWin: number;
  bonusWin: number;
  /** baseWin + bonusWin, minor units. */
  win: number;
}

/** A finished round, as returned by engine.scoreRound and passed back from options.onPlay. */
export interface RoundResult {
  /** The balls in draw order (20 numbers, 1..80). */
  drawnBalls: number[];
  betPerCard: number;
  totalBet: number;
  totalWin: number;
  /** One entry per card slot. */
  cards: CardResult[];
  /** Bonus each card carries into its next round (null = none). Keep it on the server for the next scoreRound. */
  nextMultipliers: Array<CardBonus | null>;
  /** Any extra fields the host adds (round id, balance...) are passed through untouched. */
  [extra: string]: unknown;
}

export interface MathProfile {
  id: string;
  targetRtp: number;
  poolSize: number;
  drawCount: number;
  minPicks: number;
  maxPicks: number;
  maxCards: number;
  /** Most numbers all cards together may hold when every card plays (30). */
  maxTotalPicks: number;
  /** Level with 1-3 cards in play: 1, meaning no NEXT GAME bonus (normal prizes only). */
  bonusMultiplier: number;
  /** ALL CARDS bonus level per card slot ([2, 3, 4, 5]) when every card plays. */
  allCardsBonus: readonly number[];
  /** payTables[level][picks][hits] = pay in multiples of the bet, for cards at that bonus level. */
  payTables: Record<number, Record<number, Record<number, number>>>;
  /** The 1-3 card (no bonus) tables: payTables[bonusMultiplier]. */
  payTable: Record<number, Record<number, number>>;
}

export type ProfileId = 'rtp85' | 'rtp90' | 'rtp92' | 'rtp95';

/** The host's own sounds, played instead of the built-in ones. */
export interface HostAudio {
  enabled: boolean;
  setFiles(urls: Record<string, string>): void;
  play(name: 'tap' | 'start' | 'ball' | 'hit' | 'win'): void;
  destroy(): void;
}

export interface GameOptions {
  /**
   * Required. Called when the player presses PLAY (or Auto Play starts a round). The host charges the bet, plays
   * the round on its server and resolves with the result. Reject to cancel the round; an error with a
   * `displayMessage` string shows that text to the player.
   */
  onPlay(request: RoundRequest): Promise<RoundResult>;
  /** Base URL of the asset folder (see ASSET_MANIFEST). Without it the built-in vector art and sounds are used. */
  assetPath?: string;
  /** Override individual manifest paths, relative to assetPath. Set a path to '' to skip that file. */
  assets?: { textures?: Record<string, string>; sounds?: Record<string, string> };
  /** Which pay table the INFO screen shows. Must match the server's profile. Default 'rtp92'. */
  profile?: ProfileId | MathProfile;
  /** Allowed bets per card, minor units. Default [10, 20, 50, 100, 200, 500, 1000]. */
  bets?: number[];
  /** Starting bet per card (one of `bets`). */
  defaultBet?: number;
  /** Formats minor units for display. Default: (v) => (v / 100).toFixed(2). */
  formatMoney?(minorUnits: number): string;
  /** Product name for the built-in logo. Default { title: 'ULTIMATE', subtitle: 'KENO' }. */
  gameName?: { title?: string; subtitle?: string };
  /** Numbers already on each card, e.g. restored from the last session. */
  initialCards?: number[][];
  /** NEXT GAME bonuses the server still holds for each card (its last nextMultipliers). */
  initialMultipliers?: Array<CardBonus | null>;
  /**
   * Player balance in minor units, shown in the BALANCE meter (display only: the host keeps the wallet).
   * Update it with GameController.setBalance, or return a numeric `balance` on each round result.
   */
  balance?: number;
  /** Sound on at start. Default true. */
  sound?: boolean;
  /** Plays the game's sounds instead of the built-in ones. */
  audio?: HostAudio;
  /** Show the AUTO PLAY button. Default true. */
  autoPlay?: boolean;
  /** Highest render resolution (device pixel ratio cap). Default 2: sharp on iPhone, a third of the memory of 3. */
  maxResolution?: number;
  /** Default true. False saves GPU memory on very low-end devices. */
  antialias?: boolean;
  /** Shows a menu button beside INFO. Called when it is tapped, with its top left corner (CSS pixels in the container). */
  onMenu?(corner: { x: number; y: number }): void;
  onReady?(game: GameController): void;
  /** After a round has been fully shown. */
  onRoundComplete?(result: RoundResult): void;
  /** onPlay rejected, or its result failed validation. */
  onError?(error: unknown): void;
}

export interface GameController {
  destroy(): void;
  setSound(on: boolean): void;
  /** Shows a new balance (minor units) in the BALANCE meter. */
  setBalance(minor: number): void;
  /** Opens the INFO pop-up (not while a round is being played). */
  openInfo(): void;
  stopAutoPlay(): void;
  readonly destroyed: boolean;
}

export function start(container: HTMLElement, options: GameOptions): Promise<GameController>;
export function destroy(): void;

export const ASSET_MANIFEST: {
  textures: Record<string, string>;
  sounds: Record<string, string>;
};
export const GAME_NAME: { title: string; subtitle: string };
