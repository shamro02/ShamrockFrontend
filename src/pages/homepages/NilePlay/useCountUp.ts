// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { useEffect, useRef, useState } from "react";
//
// /** Animates a number from its previous value to `target`. */
// export function useCountUp(target: number, duration = 1200) {
//   const [value, setValue] = useState(target);
//   const from = useRef(target);
//   const frame = useRef(0);
//
//   useEffect(() => {
//     const start = from.current;
//     if (start === target) return;
//     if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
//       from.current = target;
//       setValue(target);
//       return;
//     }
//     const t0 = performance.now();
//     const tick = (now: number) => {
//       const t = Math.min(1, (now - t0) / duration);
//       const v = start + (target - start) * (1 - (1 - t) ** 3);
//       from.current = v;
//       setValue(v);
//       if (t < 1) frame.current = requestAnimationFrame(tick);
//     };
//     frame.current = requestAnimationFrame(tick);
//     return () => cancelAnimationFrame(frame.current);
//   }, [target, duration]);
//
//   return value;
// }
//
export {};
