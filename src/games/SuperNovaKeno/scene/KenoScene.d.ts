import type { Container } from "pixi.js";
import type { SceneTextures } from "./textures";

export type CellState = "normal" | "picked" | "hit";
export type SceneButton = "betUp" | "betDown" | "erase" | "quickPick" | "max" | "autoPlay" | "reveal";

/** Exactly what the scene draws — built from the game's state in SuperNovaKenoGame.tsx. */
export interface SceneView {
  /** One per number, 1-80 in order. */
  cells: CellState[];
  /** Newest ball first, as shown top-to-bottom in the tube. */
  balls: { number: number; hit: boolean }[];
  matchedText: string;
  /** Winning rows, most hits first; pays in dollars at the current bet. */
  paytable: { hits: number; pay: number }[];
  /** Matches so far, or -1 with no draw on the board. */
  hitCount: number;
  /** Top prize box. */
  progressive: string;
  message: string;
  entries: string;
  gameWin: string;
  /** What the finished round paid; 0 during a draw or after a loss. */
  win: number;
  /** The matching last ball, when it multiplies the win (plays the HIT WIN animation). */
  hitWin: number | null;
  /** The round's prize as soon as all balls are drawn. */
  prize: number;
  /** HIT WIN goes on to CONGRATULATIONS. */
  celebrate: boolean;
  totalBet: string;
  drawing: boolean;
  gridEnabled: boolean;
  autoPlay: boolean;
  buttons: Record<SceneButton, boolean>;
}

export interface SceneHandlers {
  onCell: (n: number) => void;
  onButton: (id: SceneButton) => void;
  onMenu: () => void;
  /** A ball has landed in the tube. */
  onBallLand: (isHit: boolean) => void;
  /** The HIT WIN sun has reached the board. */
  onHitWin: () => void;
}

export class KenoScene extends Container {
  constructor(options: { textures: SceneTextures } & SceneHandlers);
  update(view: SceneView): void;
  tick(deltaMS: number): void;
}
