import { useEffect, useRef, useState } from "react";
import { CANVAS_WIDTH, CANVAS_HEIGHT } from "./pixi/FruityScene";

const ASSET_BASE = "/symbols/fruity777";

/** How long the FREE GAMES intro stays up before the round starts on its own (tap skips it). */
const INTRO_AUTO_CLOSE_MS = 3500;
/** How long the Big Win total takes to count up from 0. */
const COUNT_UP_MS = 2200;

const OVERLAY_CSS = `
@keyframes f7-fg-in { from { opacity: 0; transform: scale(1.08); } to { opacity: 1; transform: scale(1); } }
@keyframes f7-fg-pop { 0% { opacity: 0; transform: scale(.4); } 70% { opacity: 1; transform: scale(1.08); } 100% { transform: scale(1); } }
@keyframes f7-fg-blink { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
@keyframes f7-fg-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-12px); } }
.f7-fg-in { animation: f7-fg-in .5s ease-out both; }
.f7-fg-pop { animation: f7-fg-pop .7s cubic-bezier(.2,.9,.3,1.2) both; }
.f7-fg-blink { animation: f7-fg-blink 1.2s ease-in-out infinite; }
.f7-fg-float { animation: f7-fg-float 2.6s ease-in-out infinite; }
`;

const GOLD_AMOUNT_STYLE = {
  background: "linear-gradient(180deg, #fffbe0 0%, #ffe066 35%, #f59e0b 70%, #b45309 100%)",
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
  filter: "drop-shadow(0 6px 0 #7c2d12) drop-shadow(0 0 24px rgba(251,191,36,.8))",
} as const;

/** Full-screen FREE GAMES intro (FreeSpinBg.png) shown right after the bonus bells — closes
 * itself after INTRO_AUTO_CLOSE_MS or on tap, then the game swaps to FreeGameBg.png. */
export function FreeGamesIntro({ spins, onDone }: { spins: number; onDone: () => void }) {
  const doneRef = useRef(false);
  const finish = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  };

  useEffect(() => {
    const id = window.setTimeout(finish, INTRO_AUTO_CLOSE_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="f7-fg-in absolute inset-0 z-30 cursor-pointer select-none" onClick={finish}>
      <style>{OVERLAY_CSS}</style>
      <img src={`${ASSET_BASE}/FreeSpinBg.png`} alt="Free Games" className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      {/* Sits under the picture's own "FREE GAMES" title (right half of the image). */}
      <div className="f7-fg-pop absolute left-[930px] top-[680px] w-[600px] text-center" style={{ animationDelay: ".35s" }}>
        <div className="text-[110px] font-black italic leading-none" style={GOLD_AMOUNT_STYLE}>
          {spins}
        </div>
        <div className="mt-1 text-[46px] font-black tracking-wider text-white" style={{ textShadow: "0 4px 0 #166534, 0 0 18px rgba(0,0,0,.5)" }}>
          FREE SPINS
        </div>
      </div>
      <div className="f7-fg-blink absolute bottom-[60px] left-0 w-full text-center text-[32px] font-bold tracking-[0.3em] text-white" style={{ textShadow: "0 3px 6px rgba(0,0,0,.7)" }}>
        TAP TO START
      </div>
    </div>
  );
}

/** End-of-round summary: bigWin.png with the round's total win counting up underneath in big
 * gold digits, over a fountain of coins shooting up from the bottom of the screen. */
export function FreeGamesBigWin({ totalWin, onClose }: { totalWin: number; onClose: () => void }) {
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min((now - start) / COUNT_UP_MS, 1);
      setShown(totalWin * (1 - Math.pow(1 - t, 3)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [totalWin]);

  return (
    <div
      className="f7-fg-in absolute inset-0 z-30 select-none"
      style={{ background: "radial-gradient(ellipse at 50% 45%, rgba(60,20,90,.85) 0%, rgba(0,0,0,.92) 75%)" }}
    >
      <style>{OVERLAY_CSS}</style>
      <CoinFountain />
      <div className="relative flex h-full flex-col items-center justify-center">
        <img src={`${ASSET_BASE}/bigWin.png`} alt="Big Win" className="f7-fg-pop f7-fg-float w-[720px]" draggable={false} />
        <div className="f7-fg-pop -mt-2 text-[150px] font-black leading-none tabular-nums" style={{ ...GOLD_AMOUNT_STYLE, animationDelay: ".3s" }}>
          {shown.toFixed(2)}
        </div>
        <div className="mt-3 text-[30px] font-bold tracking-[0.25em] text-white/80">TOTAL FREE GAMES WIN</div>
        <button
          onClick={onClose}
          className="mt-8 rounded-full bg-gradient-to-b from-yellow-300 via-amber-500 to-orange-600 px-16 py-4 text-[36px] font-black text-white shadow-[0_6px_0_#7c2d12,0_10px_18px_rgba(0,0,0,.6)] active:translate-y-[4px] active:shadow-[0_2px_0_#7c2d12]"
          style={{ textShadow: "0 3px 0 #9a3412" }}
        >
          COLLECT
        </button>
      </div>
    </div>
  );
}

/** Coin fountain on a plain 2D canvas: coins launch upward from three jets along the bottom
 * edge, arc under gravity and fall back down, spinning (flip via horizontal squash) as they go.
 * Keeps showering for as long as it's mounted. */
function CoinFountain() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const img = new Image();
    img.src = `${ASSET_BASE}/coin.webp`;

    const W = CANVAS_WIDTH;
    const H = CANVAS_HEIGHT;
    const GRAVITY = 1500; // px/s²
    const JETS = [W * 0.2, W * 0.5, W * 0.8];
    type Coin = { x: number; y: number; vx: number; vy: number; size: number; phase: number; spin: number };
    const coins: Coin[] = [];

    const launch = () => {
      const jet = JETS[Math.floor(Math.random() * JETS.length)];
      coins.push({
        x: jet + (Math.random() - 0.5) * 120,
        y: H + 50,
        vx: (Math.random() - 0.5) * 650,
        vy: -(1250 + Math.random() * 650), // peaks between ~520px and ~1080px up
        size: 46 + Math.random() * 44,
        phase: Math.random() * Math.PI * 2,
        spin: 5 + Math.random() * 9,
      });
    };

    const start = performance.now();
    let last = start;
    let spawnAcc = 0;
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      // Big burst for the first 2.5s, then a steady shower.
      const rate = now - start < 2500 ? 90 : 35; // coins per second
      spawnAcc += rate * dt;
      while (spawnAcc >= 1) {
        launch();
        spawnAcc -= 1;
      }

      ctx.clearRect(0, 0, W, H);
      for (let i = coins.length - 1; i >= 0; i--) {
        const c = coins[i];
        c.vy += GRAVITY * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.phase += c.spin * dt;
        if (c.vy > 0 && c.y > H + 100) {
          coins.splice(i, 1);
          continue;
        }
        if (!img.complete || img.naturalWidth === 0) continue;
        const flip = Math.cos(c.phase);
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.scale(Math.max(Math.abs(flip), 0.08), 1);
        ctx.globalAlpha = 0.75 + 0.25 * Math.abs(flip); // edge-on coins look a touch darker
        ctx.drawImage(img, -c.size / 2, -c.size / 2, c.size, c.size);
        ctx.restore();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} width={CANVAS_WIDTH} height={CANVAS_HEIGHT} className="pointer-events-none absolute inset-0 h-full w-full" />;
}
