import { Container } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { NumberCell } from './NumberCell.js';

export class NumberGrid extends Container {
  constructor(textures, { onSelect } = {}) {
    super();
    const { cols, rows, x, y, pitchX, pitchY, cell } = LAYOUT.grid;
    this.glowLayer = new Container();
    this.cellLayer = new Container();
    this.addChild(this.glowLayer, this.cellLayer);

    this.cells = [];
    for (let i = 0; i < cols * rows; i++) {
      const c = new NumberCell(i + 1, textures.cell, cell, onSelect);
      c.position.set(x + (i % cols) * pitchX, y + Math.floor(i / cols) * pitchY);
      // glow lives on a lower layer so it never covers neighbouring cells
      c.glow.position.copyFrom(c.position);
      this.glowLayer.addChild(c.glow);
      this.cellLayer.addChild(c);
      this.cells.push(c);
    }
  }

  update(cellStates, enabled = true) {
    cellStates.forEach((state, i) => {
      this.cells[i].setState(state);
      this.cells[i].setEnabled(enabled);
    });
  }

  tick(deltaMS) {
    this.cells.forEach((c) => c.tick(deltaMS));
  }
}
