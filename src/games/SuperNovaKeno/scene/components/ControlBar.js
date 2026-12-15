import { Container } from 'pixi.js';
import { LAYOUT } from '../config/layout.js';
import { TEXT } from '../config/theme.js';
import { makeText } from '../utils/display.js';
import { GameButton } from './GameButton.js';
import { InfoBox } from './InfoBox.js';

/** Bottom row: credit readouts, action buttons and the main reveal button. */
export class ControlBar extends Container {
  constructor(textures, { onButton } = {}) {
    super();
    const label = makeText('BALANCE', TEXT.entriesLabel);
    label.position.set(LAYOUT.entriesLabel.x, LAYOUT.entriesLabel.y);
    this.addChild(label);

    this.boxes = {};
    LAYOUT.infoBoxes.forEach((box) => {
      const style = box.id === 'entries' ? TEXT.entriesValue : TEXT.infoValue;
      const b = new InfoBox(box, textures.infoBox[box.id], style);
      this.boxes[box.id] = b;
      this.addChild(b);
    });

    const { y, w, h } = LAYOUT.button;
    this.buttons = {};
    const lights = (kind, phase) => ({
      panel: textures.lights[kind], led: textures.fx.led, star: textures.fx.sparkle, phase, area: LAYOUT.buttonLights[kind],
    });
    LAYOUT.buttons.forEach(({ id, label: text, x }, i) => {
      const btn = new GameButton({
        id, label: text, textures: textures.button, width: w, height: h,
        textStyle: TEXT.button, onPress: onButton, sheen: textures.fx.sheen,
        internal: textures.fx, lights: lights('button', i * 0.2),
      });
      btn.position.set(x, y);
      this.buttons[id] = btn;
      this.addChild(btn);
    });

    const r = LAYOUT.reveal;
    const reveal = new GameButton({
      id: r.id, label: r.label, textures: textures.reveal, width: r.w, height: r.h,
      textStyle: TEXT.reveal, skew: -0.18, onPress: onButton, sheen: textures.fx.sheen,
      internal: textures.fx, lights: lights('reveal', 0.8),
    });
    reveal.position.set(r.x, r.y);
    reveal.label.rotation = -0.08;
    this.buttons[r.id] = reveal;
    this.addChild(reveal);

    // - / + bet controls in the first slot of the row
    const st = LAYOUT.betStepper;
    [['minus', st.minus], ['plus', st.plus]].forEach(([name, { id, x, y: sy }]) => {
      const btn = new GameButton({
        id, textures: textures.stepper[name], width: st.size, height: st.size, onPress: onButton,
        sheen: textures.fx.sheen, lights: { ...lights('stepper', 0), glyph: textures.glyph[name] },
      });
      btn.position.set(x, sy);
      this.buttons[id] = btn;
      this.addChild(btn);
    });
  }

  /** Live winnings during a draw (see KenoScene.refreshGrid). */
  setGameWin(text) {
    this.boxes.gameWin.setValue(text);
  }

  tick(deltaMS) {
    Object.values(this.buttons).forEach((b) => b.tick(deltaMS));
    Object.values(this.boxes).forEach((b) => b.tick(deltaMS));
  }

  update({ entries, gameWin, totalBet, buttons, autoPlay, drawing, win }) {
    this.boxes.entries.setValue(entries);
    this.boxes.gameWin.setValue(gameWin);
    this.boxes.totalBet.setValue(totalBet);

    Object.entries(buttons ?? {}).forEach(([id, enabled]) => this.buttons[id]?.setEnabled(enabled));
    // button lights run through a draw, and between the rounds of auto play
    Object.values(this.buttons).forEach((b) => b.setPlaying(drawing || autoPlay));
    // after a win the lights stay off until the next draw
    Object.values(this.buttons).forEach((b) => b.lights.setMuted(win > 0));
    const auto = this.buttons.autoPlay;
    auto.setActive(autoPlay);
    auto.setLabel(autoPlay ? 'STOP' : 'AUTO PLAY');
  }
}
