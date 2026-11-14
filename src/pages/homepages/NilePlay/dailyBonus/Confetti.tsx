// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// /** Canvas confetti for the Nile Play daily bonus (ported from the Nile Play design project). */
// import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
//
// const COLORS = ["#ffd668", "#f8dc9a", "#ffb84d", "#b895f8", "#9b6cf0", "#4fe0cc", "#ff6f99", "#ffffff"];
//
// export interface ConfettiHandle {
//   /** Burst confetti from a point, in the canvas's own pixels. */
//   burst: (x: number, y: number, count?: number) => void;
//   /** Confetti falling from the top edge. */
//   rain: (count?: number) => void;
// }
//
// interface Piece {
//   x: number;
//   y: number;
//   vx: number;
//   vy: number;
//   rot: number;
//   vr: number;
//   w: number;
//   h: number;
//   color: string;
//   life: number;
//   max: number;
// }
//
// /** A canvas that fills its parent and draws confetti on request. */
// export const Confetti = forwardRef<ConfettiHandle, { width: number; height: number }>(function Confetti({ width, height }, ref) {
//   const canvasRef = useRef<HTMLCanvasElement>(null);
//   const pieces = useRef<Piece[]>([]);
//   const frame = useRef(0);
//
//   const run = () => {
//     if (frame.current) return;
//     let last = performance.now();
//     const tick = (now: number) => {
//       const canvas = canvasRef.current;
//       const ctx = canvas?.getContext("2d");
//       if (!canvas || !ctx) return;
//       const dt = Math.min(0.05, (now - last) / 1000);
//       last = now;
//       ctx.clearRect(0, 0, canvas.width, canvas.height);
//       const list = pieces.current;
//       for (let i = list.length - 1; i >= 0; i--) {
//         const p = list[i];
//         p.life += dt;
//         if (p.life > p.max || p.y > canvas.height + 30) {
//           list.splice(i, 1);
//           continue;
//         }
//         p.vy += 520 * dt;
//         p.vx *= 0.985;
//         p.vy *= 0.985;
//         p.x += p.vx * dt;
//         p.y += p.vy * dt;
//         p.rot += p.vr * dt;
//         ctx.save();
//         ctx.globalAlpha = Math.min(1, (p.max - p.life) * 2.5);
//         ctx.translate(p.x, p.y);
//         ctx.rotate(p.rot);
//         ctx.scale(1, Math.cos(p.rot * 1.7));
//         ctx.fillStyle = p.color;
//         ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
//         ctx.restore();
//       }
//       frame.current = list.length ? requestAnimationFrame(tick) : 0;
//     };
//     frame.current = requestAnimationFrame(tick);
//   };
//
//   const add = (x: number, y: number, vx: number, vy: number) => {
//     pieces.current.push({
//       x,
//       y,
//       vx,
//       vy,
//       rot: Math.random() * Math.PI,
//       vr: (Math.random() - 0.5) * 14,
//       w: 7 + Math.random() * 6,
//       h: 4 + Math.random() * 4,
//       color: COLORS[Math.floor(Math.random() * COLORS.length)],
//       life: 0,
//       max: 2.2 + Math.random() * 1.2,
//     });
//   };
//
//   useImperativeHandle(ref, () => ({
//     burst(x, y, count = 90) {
//       if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
//       for (let i = 0; i < count; i++) {
//         const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
//         const s = 260 + Math.random() * 520;
//         add(x, y, Math.cos(a) * s, Math.sin(a) * s);
//       }
//       run();
//     },
//     rain(count = 70) {
//       const canvas = canvasRef.current;
//       if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
//       for (let i = 0; i < count; i++) {
//         add(Math.random() * canvas.width, -20 - Math.random() * 160, (Math.random() - 0.5) * 120, 60 + Math.random() * 120);
//       }
//       run();
//     },
//   }));
//
//   useEffect(() => () => cancelAnimationFrame(frame.current), []);
//
//   return <canvas ref={canvasRef} width={width} height={height} aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 h-full w-full" />;
// });
//
//
//
export {};
