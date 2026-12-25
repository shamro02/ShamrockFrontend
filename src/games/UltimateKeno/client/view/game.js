// The game screen: one instance inside one host element. It sends round requests to the host (options.onPlay),
// receives finished results, and animates them. It never draws balls and never works out a prize.
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { checkRoundResult } from '../engine/score.js';
import { cryptoRng, seededRng } from '../engine/rng.js';
import { getProfile } from '../engine/profiles.js';
import {
  ALL_CARDS_PICKS, AUTO_PAUSE_MS, AUTO_WIN_PAUSE_MS, CARDS, CELEBRATE_TIMES, DEFAULT_BETS, DEFAULT_PICKS, GAME_NAME,
  INTRO_MS, SPEED_MS,
} from './config.js';
import { TableState } from './state.js';
import { COLORS } from './theme.js';
import { tall, wide } from './layouts.js';
import {
  CONTROL, MeterText, THEME, button, fit, label, pressable, runTweens, stopTweens, tween,
} from './kit.js';
import {
  Backdrop, CardPanel, freeBallTextures, initFills, buildAllCards, buildAuto, buildBetAmount, buildBoard, buildConsole, buildLogo, buildMenu, buildStart, buildStep, buildTab,
} from './parts.js';
import { dialogs } from './dialogs.js';
import { createAudio } from './audio.js';
import { loadAssets, unloadAssets } from './assets.js';
import { LIFE_MS, showWinBanner } from './winbanner.js';
import { boardWave, flyPoints, glowBox, lightConsole, startBanner } from './fx.js';

const defaultMoney = (minor) => (minor / 100).toFixed(2);

export async function createGame(container, options = {}) {
  if (!(container instanceof HTMLElement)) throw new TypeError('start(container, options): container must be an HTMLElement');
  if (typeof options.onPlay !== 'function') throw new TypeError('start(container, options): options.onPlay(request) is required');

  const rules = typeof options.profile === 'object' && options.profile ? options.profile : getProfile(options.profile);
  const money = options.formatMoney ?? defaultMoney;
  const name = { ...GAME_NAME, ...options.gameName };
  const bets = options.bets?.length ? options.bets : DEFAULT_BETS;
  const autoPlayAllowed = options.autoPlay !== false;
  const maxResolution = options.maxResolution ?? 2;

  const table = new TableState({
    rules, bets, bet: options.defaultBet, cards: options.initialCards, multipliers: options.initialMultipliers, rng: cryptoRng(),
  });
  const ui = { auto: false, infoPage: 0, infoPicks: rules.minPicks, dialog: null, winShown: 0 };
  // Player balance, in minor units, for display only: the host owns the wallet. It comes from options.balance,
  // controller.setBalance(), or a numeric `balance` field on a round result. null = not supplied (shows a dash).
  const validBalance = (v) => (Number.isFinite(v) ? v : null);
  let balance = validBalance(options.balance);
  let balanceBefore = balance; // restored if the host refuses a round
  const audio = options.audio ?? createAudio({ enabled: options.sound !== false });
  const play = (n) => audio.play(n);

  let destroyed = false;
  let app = null;
  let assets = { textures: {}, sounds: {}, urls: [] };
  let resizeObserver = null;
  let L; // current layout
  let S; // current scene parts
  let textScale = 1;
  let backdrop;
  const stage = new Container();

  // --- actions -----------------------------------------------------------------------------------
  const targets = () => (table.selected < 0 ? CARDS.map((_, i) => i) : [table.selected]);
  let wait = 0; // ms until the next ball
  let autoWait = 0; // ms until Auto Play starts the next round
  let clock = 0;
  let requestedAt = 0;

  /** Runs a set-up change, warning if it would forfeit a waiting NEXT GAME bonus. */
  const change = (fn) => {
    const lost = table.forfeits(fn);
    fn();
    if (lost.length) toast(`NEXT GAME BONUS ON CARD ${lost.map((i) => CARDS[i].id).join(', ')}\nNEEDS THE SAME BET, PICKS AND CARDS IN PLAY`);
  };
  const totalCapMessage = () => `MAXIMUM ${rules.maxTotalPicks} NUMBERS CAN BE SELECTED\nWHEN ALL ${rules.maxCards} CARDS ARE ACTIVE`;
  /** Runs a set-up change that may hit the combined number cap, and says so if it does. */
  const capped = (fn) => () => {
    let result;
    change(() => { result = fn(); });
    if (result === 'total') toast(totalCapMessage());
  };
  /** Wraps a control that does nothing while a round is being played. */
  const idle = (fn) => () => {
    if (table.busy) return;
    play('tap');
    fn();
    ui.winShown = table.win;
    autoWait = Math.max(autoWait, 1500); // time to finish a change before Auto Play goes on
    render();
  };

  const actions = {
    all: idle(capped(() => table.allCards(ALL_CARDS_PICKS))),
    card: (i) => idle(() => change(() => table.select(i))),
    quick: idle(capped(() => table.quickPick(targets(), DEFAULT_PICKS))),
    erase: idle(() => change(() => table.erase(targets()))),
    bet: idle(() => change(() => table.cycleBet())),
    changeBet: (step) => () => {
      if (table.busy) return;
      if (!table.canChangeBet(step)) return toast(`${step > 0 ? 'MAXIMUM' : 'MINIMUM'} BET PER CARD IS ${money(table.betPerCard)}`);
      idle(() => change(() => table.changeBet(step)))();
    },
    auto: () => {
      if (!autoPlayAllowed) return;
      if (ui.auto) { play('tap'); stopAuto(); return; }
      if (!table.busy && !ready()) return;
      ui.auto = true;
      if (table.busy) { play('tap'); render(); } else start();
    },
    info: idle(() => openDialog('info')),
  };

  function tapCell(n) {
    if (table.drawing) return skipDraw();
    if (table.busy) return;
    if (table.selected < 0) {
      toast('TOUCH CARD A, B, C OR D TO PICK NUMBERS');
      S.tabs.forEach((t) => tween(500, (k) => { if (!t.destroyed) t.alpha = 1 - 0.55 * Math.sin(k * Math.PI * 2) ** 2; }));
      return;
    }
    let result;
    change(() => { result = table.toggleMark(table.selected, n); });
    if (result === 'full') return toast(`CARD ${CARDS[table.selected].id} IS FULL: ${rules.maxPicks} NUMBERS MAXIMUM`);
    if (result === 'total') return toast(totalCapMessage());
    play('tap');
    ui.winShown = table.win;
    autoWait = Math.max(autoWait, 1500);
    render();
  }

  /** True if a round can start; otherwise tells the player why not. */
  function ready() {
    const why = table.blocked();
    if (why?.total) toast(totalCapMessage());
    else if (why) toast(`PICK ${rules.minPicks} TO ${rules.maxPicks} NUMBERS ON ${why.card < 0 ? 'A CARD' : `CARD ${CARDS[why.card].id}`}`);
    return !why;
  }

  function stopAuto() {
    ui.auto = false;
    render();
  }

  let stopWave = () => {};
  function start() {
    if (table.drawing) return skipDraw();
    if (table.busy) return;
    if (!ready()) return ui.auto && stopAuto();
    const request = table.begin();
    // Show the stake as taken straight away; the host's figure replaces this when the round arrives.
    balanceBefore = balance;
    if (balance !== null) balance -= request.totalBet;
    play('start');
    clearLayer(S.toastLayer);
    ui.winShown = 0;
    render();
    requestedAt = clock;
    const b = L.board;
    clearLayer(S.fxLayer);
    lightConsole(S.fxLayer, L.console);
    startBanner(S.fxLayer, {
      x: b.x + b.cw * 5, y: b.y + b.ch * 4 + b.gap / 2, width: b.cw * 10 + 6, scale: L.name === 'tall' ? 1.25 : 1, ms: INTRO_MS * 1.15,
    });
    sharpen(S.fxLayer);
    stopWave = boardWave(S.cells, INTRO_MS);
    Promise.resolve()
      .then(() => options.onPlay(structuredClone(request)))
      .then((result) => {
        if (destroyed) return;
        const problem = checkRoundResult(result, request, rules);
        if (problem) throw new Error(`Invalid round result: ${problem}`);
        table.accept(result);
        wait = Math.max(0, INTRO_MS - (clock - requestedAt) * 1000);
        render();
      })
      .catch((error) => {
        if (destroyed) return;
        table.abort();
        balance = balanceBefore;
        stopWave();
        clearLayer(S.fxLayer);
        ui.auto = false;
        render();
        toast(error?.displayMessage ?? 'THE ROUND COULD NOT BE PLAYED');
        options.onError?.(error);
      });
  }

  function drawBall() {
    const n = table.reveal();
    const hit = table.cards.some((c, i) => table.isPlaying(i) && c.marks.includes(n));
    play(hit ? 'hit' : 'ball');
    render();
    const cell = S.cells[n];
    cell.parent.addChild(cell); // above its neighbours while it pops
    tween(hit ? 260 : 150, (k) => { if (!cell.destroyed) cell.scale.set(1 + (hit ? 0.3 : 0.12) * Math.sin(k * Math.PI)); });
  }

  let stopCount = () => {};
  function finishDraw() {
    stopWave();
    clearLayer(S.fxLayer);
    table.finish();
    // The host's balance after the round if it sent one; otherwise the stake already taken plus the win.
    const reported = validBalance(table.result.balance);
    if (reported !== null) balance = reported;
    else if (balance !== null) balance += table.result.totalWin;
    // Only a win made with the NEXT GAME bonus, of CELEBRATE_TIMES or more, gets the big announcement.
    const announce = CARDS.some((_, i) => table.celebrated(i, CELEBRATE_TIMES));
    autoWait = announce ? AUTO_WIN_PAUSE_MS : AUTO_PAUSE_MS;
    render();
    const total = table.win;
    if (total) {
      play(announce ? 'win' : 'hit');
      if (announce) celebrate();
      const lead = announce ? 900 : 150, ms = lead + 900;
      stopCount = tween(ms, (k) => {
        ui.winShown = Math.round(total * Math.max(0, (k * ms - lead) / (ms - lead)));
        if (!destroyed) renderMeters();
      });
    }
    options.onRoundComplete?.(structuredClone(table.result));
  }

  function celebrate() {
    const won = CARDS.map((c, i) => i).filter((i) => table.celebrated(i, CELEBRATE_TIMES));
    const wins = won.map((i) => ({ card: CARDS[i].id, hits: table.cardResult(i).hitCount }));
    const total = won.reduce((sum, i) => sum + table.cardWin(i), 0);
    const amount = (k) => money(Math.round(total * k));
    const b = L.board;
    clearLayer(S.winLayer);
    showWinBanner(S.winLayer, { x: b.x + b.cw * 5, y: b.y + b.ch * 4 + b.gap / 2, scale: L.name === 'tall' ? 1.2 : 1, wins, amount });
    const scale = L.name === 'tall' ? 1.2 : 1;
    const well = L.wells[0];
    glowBox(S.winLayer, well, LIFE_MS);
    won.forEach((i, order) => {
      const [px, py, pw, ph] = L.panels[i];
      flyPoints(S.winLayer, {
        from: { x: px + pw * 0.38, y: py + ph * 0.6 }, to: { x: well[0] + well[2] * 0.4, y: well[1] + well[3] / 2 },
        points: money(table.cardWin(i)), delay: order * 160, scale,
        onLand: () => tween(260, (k) => { if (!S.winBox.destroyed) S.winBox.scale.set(1 + 0.18 * Math.sin(k * Math.PI)); }),
      });
    });
    sharpen(S.winLayer);
  }

  function skipDraw() {
    if (table.drawing) finishDraw();
  }

  // --- dialogs and messages ----------------------------------------------------------------------
  const dialogApi = {
    page: () => ui.infoPage,
    setPage: (page) => { ui.infoPage = page; play('tap'); showDialog(); },
    picks: () => ui.infoPicks,
    setPicks: (p) => { ui.infoPicks = p; play('tap'); showDialog(); },
    close: () => { ui.dialog = null; play('tap'); showDialog(); },
    money,
    rules,
    payTables: rules.payTables ?? { [rules.bonusMultiplier]: rules.payTable },
    get betPerCard() { return table.betPerCard; },
    sound: () => audio.enabled,
    toggleSound: () => { audio.enabled = !audio.enabled; },
  };
  function openDialog(which) {
    ui.dialog = which;
    const marks = table.cards[Math.max(0, table.selected)].marks.length;
    ui.infoPicks = marks >= rules.minPicks ? marks : ui.infoPicks;
    showDialog();
    const layer = S.dialogLayer;
    tween(180, (k) => { if (!layer.destroyed) layer.alpha = k; });
  }
  function showDialog() {
    clearLayer(S.dialogLayer);
    if (ui.dialog) S.dialogLayer.addChild(dialogs[ui.dialog](L, table, dialogApi));
    sharpen(S.dialogLayer);
  }

  const clearLayer = (layer) => layer.removeChildren().forEach((c) => c.destroy({ children: true }));

  function toast(message) {
    const layer = S.toastLayer;
    clearLayer(layer);
    const view = new Container();
    const text = label(message, L.name === 'tall' ? 25 : 22, 0xffffff, { align: 'center', lineHeight: L.name === 'tall' ? 32 : 28 });
    fit(text, L.board.cw * 10 - 40);
    const w = text.width + 50, h = text.height + 24;
    view.addChild(new Graphics().roundRect(-w / 2, -h / 2, w, h, 12).fill({ color: 0x07111f, alpha: 0.96 }).stroke({ color: THEME.accent, width: 3 }), text);
    const b = L.board;
    view.position.set(b.x + b.cw * 5, b.y + b.ch * 4 + b.gap / 2);
    view.eventMode = 'none';
    layer.addChild(view);
    sharpen(view);
    tween(2400, (k) => { if (!view.destroyed) view.alpha = Math.min(1, (1 - k) * 5); });
  }

  /** Tells the host its menu button was tapped, and where that is on the screen (CSS pixels in the container). */
  function openMenu() {
    const [x, y] = L.menu;
    options.onMenu({ x: stage.x + x * stage.scale.x, y: stage.y + y * stage.scale.y });
  }

  // --- scene -------------------------------------------------------------------------------------
  function build(layout) {
    stopTweens();
    ui.winShown = table.win;
    stage.removeChildren().forEach((c) => c.destroy({ children: true }));
    L = layout;
    const add = (c) => stage.addChild(c);
    const at = (view, p) => { view.position.set(p.x, p.y); return add(view); };
    const size = L.buttonText;
    S = {};
    add(buildLogo(L.logo, name, assets.textures.logo));
    add(buildAllCards(L.all, actions.all));
    S.tabs = CARDS.map((c, i) => add(buildTab(L.tabs[i], c, actions.card(i))));
    S.panels = CARDS.map((c, i) => add(new CardPanel(L.panels[i], c, rules.maxPicks, actions.card(i))));
    const board = buildBoard(L.board, tapCell);
    S.cells = board.cells;
    add(board.view);

    add(buildConsole(L.console, L.wells));
    S.winBox = at(new Container(), L.win); // holds the meter so it can bounce without upsetting its own scaling
    S.win = S.winBox.addChild(new MeterText(L.win.size, 0));
    S.total = at(new MeterText(L.total.size, 1), L.total); // the BALANCE meter
    at(fit(label('BET PER CARD', L.bet.size, THEME.dim), L.bet.max), L.bet);
    S.minus = add(buildStep(L.minus, -1, actions.changeBet(-1)));
    S.plus = add(buildStep(L.plus, 1, actions.changeBet(1)));

    if (options.onMenu) add(buildMenu(L.menu, openMenu));
    add(button(L.info, 'INFO', actions.info, size, CONTROL));
    S.bet = add(buildBetAmount(L.betPill, actions.bet));
    S.betNote = at(label('', L.betNote.size, THEME.dim), L.betNote);
    add(button(L.quick, 'QUICK PICK', actions.quick, size, CONTROL));
    add(button(L.erase, 'ERASE', actions.erase, size, CONTROL));
    S.auto = add(buildAuto(L.auto, actions.auto, size));
    if (!autoPlayAllowed) S.auto.visible = false;
    S.start = add(buildStart(L.start, start, size));

    const foot = (text, x, anchor) => at(label(text, L.footer.size, 0xe3efff, { anchor }), { x, y: L.footer.y });
    S.status = foot('', L.footer.status, 0.5);
    S.footWin = foot('', L.footer.win, 0);

    S.fxLayer = add(new Container());
    S.fxLayer.eventMode = 'none';
    S.winLayer = add(new Container());
    S.winLayer.eventMode = 'none';
    S.toastLayer = add(new Container());
    S.dialogLayer = add(new Container());
    render();
    showDialog();
  }

  const setText = (t, v) => { if (t.text !== v) t.text = v; };

  /** The NEXT GAME tag on card i: [times, live]. Live while it is being played for; 0 when there is none. */
  function bonusTag(i) {
    if (table.drawing) return table.activeMultiplier(i) > 1 ? [table.activeMultiplier(i), true] : [0, false];
    const pending = table.pendingBonus(i);
    return pending ? [pending.multiplier, table.phase === 'waiting'] : [0, false];
  }

  function renderMeters() {
    S.win.set(`WIN  ${money(ui.winShown)}`, L.win.max);
    S.win.alpha = 1; // same colour and brightness as the BALANCE meter, also at $0.00
    S.total.set(`BALANCE  ${balance === null ? '—' : money(balance)}`, L.total.max);
    setText(S.footWin, ui.winShown ? `WIN  ${money(ui.winShown)}` : '');
  }

  function render() {
    if (table.phase !== 'over') { stopCount(); clearLayer(S.winLayer); }
    const drawn = table.drawn;
    const over = table.phase === 'over';

    S.tabs.forEach((t, i) => t.setSelected(table.selected === i));
    S.panels.forEach((p, i) => {
      const playing = table.isPlaying(i);
      const [bonus, bonusLive] = bonusTag(i);
      const level = 0; // ALL CARDS bonus levels are listed in INFO only, not on the card panels
      const win = over && table.cardWin(i) > 0 ? money(table.cardWin(i)) : '';
      p.update({
        marks: table.cards[i].marks, playing, drawn: playing ? drawn : new Set(), hits: table.hits(i), win, bonus, bonusLive, level,
        selected: table.selected === i, showHits: playing && !!table.result,
      });
    });

    const shownCards = targets();
    for (let n = 1; n <= 80; n++) {
      const owners = shownCards.filter((i) => table.cards[i].marks.includes(n));
      const hit = drawn.has(n);
      S.cells[n].update(
        owners.length > 1 ? '*' : owners.length ? CARDS[owners[0]].id : '',
        CARDS[owners[0]]?.face,
        hit,
        over && hit && owners.some((i) => table.celebrated(i, CELEBRATE_TIMES)),
      );
    }

    S.bet.setAmount(money(table.betPerCard));
    S.minus.setEnabled(table.canChangeBet(-1));
    S.plus.setEnabled(table.canChangeBet(1));
    const count = table.playingCount;
    const totalBet = table.result ? table.result.totalBet : table.totalBet;
    setText(S.betNote, table.allCardsActive && rules.maxTotalPicks
      ? `TOTAL ${money(totalBet)} • ${table.totalMarks}/${rules.maxTotalPicks} NUMBERS`
      : `TOTAL BET ${money(totalBet)} • ${count} CARD${count === 1 ? '' : 'S'}`);
    fit(S.betNote, L.betNote.max);
    S.start.setState(table.busy || ui.auto ? 'busy' : table.blocked() ? 'off' : 'ready');
    S.auto.setActive(ui.auto);
    setText(S.status, { over: 'GAME OVER', drawing: 'GOOD LUCK', waiting: 'GOOD LUCK', idle: 'PRESS PLAY' }[table.phase]);
    renderMeters();
  }

  /** Text is rasterised, so match its resolution to the size it really appears at. */
  function sharpen(root) {
    if (root instanceof Text && root.resolution !== textScale) root.resolution = textScale;
    root.children?.forEach(sharpen);
  }

  function layoutScreen() {
    const { width, height } = app.screen;
    if (!width || !height) return;
    const layout = height > width * 1.05 ? tall : wide;
    const scale = Math.min(width / layout.w, height / layout.h);
    textScale = Math.min(maxResolution, Math.max(1, scale * app.renderer.resolution));
    if (layout !== L) build(layout);
    stage.scale.set(scale);
    stage.position.set((width - layout.w * scale) / 2, (height - layout.h * scale) / 2);
    backdrop.resize(width, height); // balls run across the whole screen, behind every part of the game
    sharpen(stage);
  }

  // --- input and loop ----------------------------------------------------------------------------
  const keys = {
    ' ': start, enter: start, a: actions.auto, '+': actions.changeBet(1), '=': actions.changeBet(1), '-': actions.changeBet(-1),
    q: actions.quick, e: actions.erase, 0: actions.all, 1: actions.card(0), 2: actions.card(1), 3: actions.card(2), 4: actions.card(3),
  };
  const keyView = (key) => ({ ' ': S.start, enter: S.start, a: S.auto, '+': S.plus, '=': S.plus, '-': S.minus })[key];
  function onKey(e) {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (ui.dialog) { if (e.key === 'Escape') dialogApi.close(); return; }
    const key = e.key.toLowerCase();
    const action = keys[key];
    if (action) {
      e.preventDefault();
      keyView(key)?.bump();
      action();
    }
  }

  function tick({ deltaMS, elapsedMS }) {
    runTweens(deltaMS);
    backdrop.tick(deltaMS / 1000);
    clock += deltaMS / 1000;
    const alpha = 0.5 + 0.5 * Math.cos(clock * 3.4);
    for (let n = 1; n <= 80; n++) if (S.cells[n].flash) S.cells[n].fade(alpha);
    S.start.animate(clock);
    S.auto.animate(clock);
    if (!table.drawing) {
      // Auto Play waits while a pop-up is open or a round is with the host.
      if (ui.auto && !ui.dialog && !table.busy && (autoWait -= elapsedMS) <= 0) start();
      return;
    }
    // Real time, so slow devices keep pace, but limited so a frozen page or hidden tab cannot skip the draw.
    wait -= Math.min(elapsedMS, 400);
    while (wait <= 0 && table.drawing) {
      if (table.shown < table.balls.length) { drawBall(); wait += SPEED_MS; } else finishDraw();
    }
  }

  // --- life cycle --------------------------------------------------------------------------------
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    stopTweens();
    resizeObserver?.disconnect();
    resizeObserver = null;
    audio.destroy();
    if (app) {
      app.canvas?.removeEventListener('keydown', onKey);
      app.ticker?.remove(tick);
      // Textures from the asset folder are freed once, by unloadAssets; detach them so the pass below skips them.
      const loaded = new Set(Object.values(assets.textures));
      const detach = (node) => {
        if (node instanceof Sprite && loaded.has(node.texture)) node.texture = Texture.EMPTY;
        node.children?.forEach(detach);
      };
      detach(app.stage);
      // The background balls share four textures: detach them here and free them once, after the scene.
      const ballTextures = backdrop?.releaseTextures() ?? [];
      // Destroys the renderer, the canvas (removed from the page), every display object, and every texture they
      // use (text, gradients, graphics).
      app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true, context: true });
      app = null;
      freeBallTextures(ballTextures);
    }
    unloadAssets(assets.urls);
  }

  const controller = {
    destroy,
    /** Turns sound on or off (the INFO page has the same switch). */
    setSound(on) { audio.enabled = !!on; },
    /** Shows the player's balance (minor units), e.g. after a top-up in the host. */
    setBalance(minor) {
      balance = validBalance(minor);
      if (!destroyed && S) renderMeters();
    },
    /** Opens the INFO pop-up (not while a round is being played). */
    openInfo() { if (!destroyed && S) actions.info(); },
    /** Stops Auto Play after the current round. */
    stopAutoPlay() { if (ui.auto) stopAuto(); },
    get destroyed() { return destroyed; },
  };

  // Initialise. Every await is followed by a destroyed check, so destroy() during start-up is safe
  // (React StrictMode mounts, unmounts and mounts again straight away).
  const pixi = new Application();
  app = pixi;
  const [loaded] = await Promise.all([
    loadAssets(options.assetPath, options.assets),
    pixi.init({
      width: Math.max(1, container.clientWidth),
      height: Math.max(1, container.clientHeight),
      antialias: options.antialias ?? true,
      autoDensity: true,
      resolution: Math.min(maxResolution, globalThis.devicePixelRatio || 1),
      background: COLORS.bgMid,
      preference: 'webgl',
    }),
  ]);
  assets = loaded;
  if (destroyed) {
    pixi.destroy({ removeView: true }, { children: true });
    unloadAssets(assets.urls);
    return controller;
  }
  audio.setFiles(assets.sounds);

  const canvas = app.canvas;
  Object.assign(canvas.style, {
    display: 'block', width: '100%', height: '100%', touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', outline: 'none',
  });
  canvas.tabIndex = 0; // keyboard shortcuts while the game has focus, never page-wide
  canvas.addEventListener('keydown', onKey);
  container.appendChild(canvas);

  initFills();
  // Background balls are decoration only, so a quick seeded generator is enough for where they fall.
  backdrop = new Backdrop(assets.textures.background, seededRng(Date.now() >>> 0));
  app.stage.addChild(backdrop, stage);
  layoutScreen();
  resizeObserver = new ResizeObserver(() => {
    if (destroyed) return;
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    if (w === app.screen.width && h === app.screen.height) return;
    app.renderer.resize(w, h);
    layoutScreen();
  });
  resizeObserver.observe(container);
  app.ticker.add(tick);
  options.onReady?.(controller);
  return controller;
}
