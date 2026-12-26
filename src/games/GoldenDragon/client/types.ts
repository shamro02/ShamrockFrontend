// Types for running the game (GoldenDragonGame.tsx).
import type { Application } from 'pixi.js';
import type { Grid, LineWin } from '../math';

/** A round's result, decided and paid by the server. The game only animates it. */
export interface SpinOutcome {
  grid: Grid;
  bet: number;
  wins: LineWin[];
  totalWin: number;
  /** The player's balance after the round (bet taken, win paid): BALANCE counts up to it with the win. */
  balance?: number;
}

export interface SpinRequest {
  /** Total bet for the round, as chosen on the bet buttons. */
  bet: number;
}

export interface GameOptions {
  /**
   * Base URL or path for artwork, e.g. "/static/slot" or "https://cdn.example.com/slot".
   * Files are read from `${assetPath}/${manifest file}@1x.webp` (or @2x). Missing files fall back
   * to built-in placeholders.
   */
  assetPath: string;
  /**
   * Asks the host for a round. The host (server or platform) decides the outcome, settles the
   * balance, and resolves with the result; the game only animates it. Reject (or throw) to refuse
   * the spin: the reels go back to where they were and the error's message is shown.
   */
  requestSpin: (request: SpinRequest) => Promise<SpinOutcome>;
  /** Whole bets offered, in dollars. */
  bets: number[];
  /**
   * The player's available balance when the game opens (the host owns it). Keep it current with
   * handle.setBalance(), or by returning `balance` in each SpinOutcome. Not given: BALANCE shows no amount.
   */
  balance?: number;
  /** Starting bet; must be one of `bets`. Default: the first. */
  initialBet?: number;
  /** Grid shown before the first spin, grid[reel][row]. Default: a fixed neutral grid. */
  initialGrid?: Grid;
  /** Game name for the title placeholder and accessibility label. Default GAME.title. */
  title?: string;
  /** Font family stack for all text. Default: system UI fonts. */
  fontFamily?: string | string[];
  /** Formats bet, win and balance amounts. Default: US dollars, e.g. $1,234.50. */
  formatAmount?: (amount: number) => string;
  /** Start in fast-spin mode. Default false. */
  turbo?: boolean;
  /** Artwork resolution to load: 1 (@1x), 2 (@2x) or 'auto' (from screen size). Default 'auto'. */
  textureResolution?: 'auto' | 1 | 2;
  /** Upper limit for the canvas pixel ratio. Default 2 (iPhones report 3; 2 saves 55% of canvas memory). */
  maxPixelRatio?: number;
  /** Design space kept free at the top of the screen, as a share of the container's width (the site's jackpot bar). */
  topInset?: number;
  /** What the control bar (the site's, outside the canvas) shows: called whenever any of it changes. */
  onControls: (controls: Controls) => void;
  /** Called once the renderer exists, e.g. to fix pointer positions on a rotated page. */
  onRenderer?: (app: Application) => void;
  /**
   * Aborting this signal destroys the game, even while it is still loading (handy in a React
   * effect cleanup, before start() has resolved). start() then resolves with a destroyed handle.
   */
  signal?: AbortSignal;
  /** Receives game events (see GameEvent). */
  onEvent?: (event: GameEvent) => void;
}

/** Everything the control bar shows. */
export interface Controls {
  bet: number;
  /** The balance to show: without a win until its reels have landed. */
  balance: number;
  /** The win on screen (0: none). */
  win: number;
  spinning: boolean;
  auto: boolean;
  turbo: boolean;
  /** The paytable is open. */
  panelOpen: boolean;
}

export type GameEvent =
  /** Core art is loaded and the first frame is drawn. `missingAssets` lists keys drawn as placeholders. */
  | { type: 'ready'; missingAssets: string[] }
  | { type: 'betChange'; bet: number }
  /** The player started a round; requestSpin is about to be called. */
  | { type: 'spinStart'; bet: number }
  /** The reels have landed on the outcome. */
  | { type: 'reelsStopped'; outcome: SpinOutcome }
  /** The win (if any) has finished counting up: a good moment for the host to refresh its balance. */
  | { type: 'roundComplete'; outcome: SpinOutcome }
  | { type: 'autoPlay'; on: boolean }
  /** requestSpin rejected, or returned an outcome the game cannot display. */
  | { type: 'error'; stage: 'request' | 'outcome'; error: unknown };

export interface GameStats {
  /** Approximate GPU memory held by this instance's textures, in bytes. */
  textureBytes: number;
  /** Approximate memory of the canvas back buffer, in bytes. */
  canvasBytes: number;
  /** The artwork resolution in use (1 or 2). */
  textureResolution: 1 | 2;
  /** Manifest keys drawn as placeholders. */
  missingAssets: string[];
}

export interface GameHandle {
  /** Starts a round, as if the spin button were pressed. */
  spin(): Promise<void>;
  /** Animates an outcome the host already has (replay, or a round started outside the game). */
  presentOutcome(outcome: SpinOutcome): Promise<void>;
  /** Current total bet. */
  readonly bet: number;
  setBet(bet: number): void;
  /** Shows the player's current available balance. Call it whenever the host's balance changes. */
  setBalance(balance: number): void;
  /** Enables or disables player input (spin, bet, auto), e.g. while the host shows a dialog. */
  setEnabled(enabled: boolean): void;
  /** Opens the pays / lines screen. */
  openInfo(): void;
  stopAutoPlay(): void;
  /** The AUTO key. */
  toggleAutoPlay(): void;
  setTurbo(turbo: boolean): void;
  /** Lands the reels at once (SPIN tapped while they turn). */
  quickStop(): void;
  /** Height kept free at the bottom of the container for the control bar, in its pixels. */
  setBottomInset(height: number): void;
  getStats(): GameStats;
  /** Removes the game and frees everything it allocated. Safe to call more than once. */
  destroy(): void;
}
