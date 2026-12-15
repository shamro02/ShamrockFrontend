import { Container } from 'pixi.js';
import { LAYOUT } from './config/layout.js';
import { BallMachine } from './components/BallMachine.js';
import { BallTube } from './components/BallTube.js';
import { ControlBar } from './components/ControlBar.js';
import { GameButton } from './components/GameButton.js';
import { HitWin } from './components/HitWin.js';
import { LogoPanel } from './components/LogoPanel.js';
import { MatchBeams } from './components/MatchBeams.js';
import { MessageBar } from './components/MessageBar.js';
import { NumberGrid } from './components/NumberGrid.js';
import { PayTable } from './components/PayTable.js';
import { PipeSystem } from './components/PipeSystem.js';
import { ProgressivePanel } from './components/ProgressivePanel.js';
import { RowBadge } from './components/RowBadge.js';
import { bakedSprite } from './utils/display.js';
import { WinBanner } from './components/WinBanner.js';
import { money } from './utils/money.js';

/** Root display object. Pure view: draws a view model and reports input through the handlers. */
export class KenoScene extends Container {
  constructor({ textures, onCell, onButton, onMenu, onBallLand, onHitWin }) {
    super();
    this.onBallLand = onBallLand;
    this.onHitWin = onHitWin;

    this.background = bakedSprite(textures.background);
    this.grid = new NumberGrid(textures, { onSelect: onCell });
    this.machine = new BallMachine(textures);
    this.tube = new BallTube(textures, {
      onLaunch: () => this.machine.flash(),
      onFall: () => this.progressive.pulse(),
      onLand: (n) => this.onBallLanded(n),
    });
    this.pipes = new PipeSystem(textures);
    this.beams = new MatchBeams(textures);
    this.progressive = new ProgressivePanel(textures);
    this.paytable = new PayTable(textures);
    this.winBanner = new WinBanner(textures);
    this.rowBadge = new RowBadge(textures);
    this.hitWin = new HitWin(textures, {
      onLand: () => this.showRowBadge(),
      onDone: () => this.celebrate(),
    });
    this.logo = new LogoPanel(textures);
    this.messageBar = new MessageBar(textures);
    this.controls = new ControlBar(textures, { onButton });

    const m = LAYOUT.menu;
    this.menu = new GameButton({
      id: 'menu', textures: textures.menu, width: m.w, height: m.h, sheen: textures.fx.sheen, onPress: () => onMenu?.(),
    });
    this.menu.position.set(m.x, m.y);

    this.addChild(
      // travelling balls sit between the pipe interiors and the pipe glass
      this.background, this.pipes.back, this.tube.travelLayer, this.pipes.front,
      this.machine.back, this.grid, this.tube, this.machine.front, this.beams,
      this.progressive, this.paytable, this.logo, this.messageBar, this.controls, this.menu,
      this.rowBadge, this.hitWin, this.winBanner,
    );
  }

  update(vm) {
    // anything that happens next closes the win message
    this.winBanner.hide();
    if (!vm.hitWin) {
      this.hitWin.hide();
      this.rowBadge.hide();
      this.paytable.setHot(false);
    }
    this.vm = vm;
    this.tube.update(vm.balls);
    this.progressive.update(vm.progressive);
    this.messageBar.update(vm);
    this.controls.update(vm);
    this.refreshGrid();
  }

  /** A matching ball has landed: its number turns yellow and a light shoots across to it. */
  onBallLanded(number) {
    this.refreshGrid();
    this.startHitWin();
    const isHit = this.vm?.cells[number - 1] === 'hit';
    this.onBallLand?.(isHit);
    if (!isHit) return;
    const ball = this.tube.balls.get(number);
    const cell = this.grid.cells[number - 1];
    if (ball && cell) this.beams.fire({ x: ball.x, y: ball.y }, { x: cell.x, y: cell.y });
  }

  /** HIT WIN starts from the final ball, once it rests in the top slot of the tube. */
  startHitWin() {
    const { hitWin, prize } = this.vm ?? {};
    if (!hitWin || this.tube.isMoving()) return;
    this.hitWin.play({ from: this.tube.balls.get(hitWin), prize });
  }

  /** The sun has reached the board: the x4 badge lights up the winning pay row until the result is cleared. */
  showRowBadge() {
    this.rowBadge.show(this.paytable.highlightY());
    this.paytable.setHot(true);
    this.onHitWin?.();
  }

  /** HIT WIN has finished: a big win goes on to CONGRATULATIONS. */
  celebrate() {
    if (this.vm?.celebrate) this.winBanner.show(this.vm.win);
  }

  /**
   * A matched number turns yellow only when its ball has landed in the tube;
   * while that ball is still rolling or falling the number stays green.
   */
  refreshGrid() {
    if (!this.vm) return;
    const cells = this.vm.cells.map((state, i) =>
      (state === 'hit' && this.tube.isInFlight(i + 1) ? 'picked' : state));
    this.grid.update(cells, this.vm.gridEnabled);

    // winnings follow the landed balls: the pay row lights up and, during a draw,
    // GAME WIN shows what the matches landed so far pay (the last ball's x4 is added with the result)
    const { paytable, hitCount, drawing } = this.vm;
    const landed = hitCount < 0 ? -1 : cells.filter((c) => c === 'hit').length;
    this.paytable.update(paytable, landed);
    if (drawing) {
      const pay = paytable.find((row) => row.hits === landed)?.pay ?? 0;
      this.controls.setGameWin(pay ? money(pay) : '');
    }
  }

  tick(deltaMS) {
    this.grid.tick(deltaMS);
    this.tube.tick(deltaMS);
    // ball-drop effects run only while balls are moving
    const dropping = this.tube.isMoving();
    this.pipes.tick(deltaMS, this.tube.travellers(), dropping);
    this.beams.tick(deltaMS);
    this.rowBadge.tick(deltaMS);
    this.hitWin.tick(deltaMS);
    this.winBanner.tick(deltaMS);
    this.paytable.tick(deltaMS);
    this.machine.tick(deltaMS, dropping);
    this.progressive.tick(deltaMS, this.tube.isFalling());
    this.controls.tick(deltaMS);
    this.menu.tick(deltaMS);
  }
}
