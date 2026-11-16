// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { useEffect, useRef } from "react";
//
// const NILE_COLORS = ["#ffd668", "#f8dc9a", "#ffb84d", "#b895f8", "#e9c170"];
// const SPARKS_PER_CLICK = 20;
//
// interface Spark {
//   x: number;
//   y: number;
//   vx: number;
//   vy: number;
//   life: number;
//   max: number;
//   size: number;
//   color: string;
// }
//
// interface Ring {
//   x: number;
//   y: number;
//   life: number;
// }
//
// /**
//  * Sparks burst out wherever the lobby is clicked or tapped — not on the header and footer menus,
//  * and not on popups (daily bonus, login). Drawn at the click's screen position on a full-screen
//  * canvas, so it must sit OUTSIDE the CSS-rotated page box on upright phones.
//  */
// export function ClickSparks() {
//   const canvasRef = useRef<HTMLCanvasElement>(null);
//
//   useEffect(() => {
//     const canvas = canvasRef.current;
//     const ctx = canvas?.getContext("2d");
//     if (!canvas || !ctx) return;
//     const colors = NILE_COLORS;
//
//     const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
//     const sparks: Spark[] = [];
//     const rings: Ring[] = [];
//     let frame = 0;
//     let last = 0;
//
//     const resize = () => {
//       const ratio = window.devicePixelRatio || 1;
//       canvas.width = window.innerWidth * ratio;
//       canvas.height = window.innerHeight * ratio;
//       ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
//     };
//     resize();
//
//     const draw = (now: number) => {
//       const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
//       last = now;
//       ctx.save();
//       ctx.setTransform(1, 0, 0, 1, 0, 0);
//       ctx.clearRect(0, 0, canvas.width, canvas.height);
//       ctx.restore();
//
//       for (let i = rings.length - 1; i >= 0; i--) {
//         const ring = rings[i];
//         ring.life += dt;
//         const t = ring.life / 0.5;
//         if (t >= 1) {
//           rings.splice(i, 1);
//           continue;
//         }
//         const grow = 1 - (1 - t) ** 3;
//         // A quick bright flash at the click point
//         if (t < 0.35) {
//           const flash = ctx.createRadialGradient(ring.x, ring.y, 0, ring.x, ring.y, 26);
//           flash.addColorStop(0, `rgba(255, 244, 210, ${0.9 * (1 - t / 0.35)})`);
//           flash.addColorStop(1, "rgba(255, 184, 77, 0)");
//           ctx.fillStyle = flash;
//           ctx.beginPath();
//           ctx.arc(ring.x, ring.y, 26, 0, Math.PI * 2);
//           ctx.fill();
//         }
//         ctx.beginPath();
//         ctx.arc(ring.x, ring.y, 8 + 42 * grow, 0, Math.PI * 2);
//         ctx.strokeStyle = `rgba(248, 220, 154, ${1 - t})`;
//         ctx.lineWidth = 4 * (1 - t) + 0.5;
//         ctx.shadowColor = "#ffb84d";
//         ctx.shadowBlur = 12;
//         ctx.stroke();
//         ctx.beginPath();
//         ctx.arc(ring.x, ring.y, 4 + 24 * grow, 0, Math.PI * 2);
//         ctx.globalAlpha = 0.8 * (1 - t);
//         ctx.strokeStyle = colors[colors.length - 1];
//         ctx.lineWidth = 2 * (1 - t) + 0.5;
//         ctx.stroke();
//         ctx.shadowBlur = 0;
//         ctx.globalAlpha = 1;
//       }
//
//       ctx.globalCompositeOperation = "lighter";
//       for (let i = sparks.length - 1; i >= 0; i--) {
//         const spark = sparks[i];
//         spark.life += dt;
//         if (spark.life >= spark.max) {
//           sparks.splice(i, 1);
//           continue;
//         }
//         spark.vy += 420 * dt;
//         spark.vx *= 0.97;
//         spark.x += spark.vx * dt;
//         spark.y += spark.vy * dt;
//         const fade = 1 - spark.life / spark.max;
//         ctx.globalAlpha = fade;
//         ctx.fillStyle = spark.color;
//         ctx.shadowColor = spark.color;
//         ctx.shadowBlur = 12;
//         ctx.beginPath();
//         ctx.arc(spark.x, spark.y, spark.size * (0.4 + 0.6 * fade), 0, Math.PI * 2);
//         ctx.fill();
//       }
//       ctx.globalAlpha = 1;
//       ctx.shadowBlur = 0;
//       ctx.globalCompositeOperation = "source-over";
//
//       frame = sparks.length || rings.length ? requestAnimationFrame(draw) : 0;
//     };
//
//     const burst = (event: PointerEvent) => {
//       const target = event.target as Element | null;
//       // Only on the lobby itself: no sparks on the header / footer menus or on any popup.
//       if (!target?.closest?.(".np-root") || target.closest("header, nav, [data-no-sparks]")) return;
//       rings.push({ x: event.clientX, y: event.clientY, life: 0 });
//       if (!reduced.matches) {
//         for (let i = 0; i < SPARKS_PER_CLICK; i++) {
//           const angle = (Math.PI * 2 * i) / SPARKS_PER_CLICK + Math.random() * 0.4;
//           const speed = 160 + Math.random() * 260;
//           sparks.push({
//             x: event.clientX,
//             y: event.clientY,
//             vx: Math.cos(angle) * speed,
//             vy: Math.sin(angle) * speed - 80,
//             life: 0,
//             max: 0.5 + Math.random() * 0.4,
//             size: 2.4 + Math.random() * 2.8,
//             color: colors[Math.floor(Math.random() * colors.length)],
//           });
//         }
//       }
//       if (!frame) {
//         last = performance.now();
//         frame = requestAnimationFrame(draw);
//       }
//     };
//
//     window.addEventListener("pointerdown", burst, true);
//     window.addEventListener("resize", resize);
//     return () => {
//       cancelAnimationFrame(frame);
//       window.removeEventListener("pointerdown", burst, true);
//       window.removeEventListener("resize", resize);
//     };
//   }, []);
//
//   return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 h-full w-full" />;
// }
//
export {};
