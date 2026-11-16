// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
// import axios from "axios";
// import {
//   collectDailyBonusRequest,
//   getDailyBonusRequest,
//   pickDailyBonusBoxRequest,
//   type DailyBonusKind,
//   type DailyBonusPending,
// } from "../../../../api/userApi";
// import { playBurst, playCoinDing, playShakeRattle, playWinChime, resumeAudio } from "../../../../games/shared/sound/soundEngine";
// import { BOX_STYLES, NP_IMAGES } from "../assets";
// import { formatBonusCountdown } from "../../../../components/dailyBonus/useDailyBonusTimer";
// import { Confetti, type ConfettiHandle } from "./Confetti";
// import { GiftBox, money, type BoxPrize } from "./GiftBox";
//
// /**
//  * The /home2 (Nile Play) daily bonus — the Nile Play popup design (purple + gold panel, turning
//  * light rays, marquee bulbs, winged crest, 8 Egyptian gift boxes, confetti, gold COLLECT plate),
//  * run by the server's daily bonus (/api/users/daily-bonus, the same one the "/" home page uses):
//  *  - the server deals the board and says what each opened box held; nothing is decided here;
//  *  - "try again": only that box opens, the player picks another;
//  *  - prize / empty: the round ends, the picked box opens, then every other box is revealed;
//  *  - the prize is paid only on COLLECT (a refresh brings an uncollected result back), then the
//  *    24h wait starts. `onClaimed` hands the new balance to the page.
//  */
//
// /** Panel size in design pixels: four columns on wide screens, two on portrait screens. */
// const WIDE = { w: 960, h: 720 };
// const TALL = { w: 620, h: 1140 };
// /** The picked box rattles at least this long while the server answers. */
// const WAIT_MIN_MS = 650;
// /** Wait after the final pick before the other boxes start opening. */
// const REVEAL_START_MS = 900;
// const REVEAL_STEP_MS = 230;
//
// type Phase = "loading" | "pick" | "busy" | "revealing" | "done" | "collecting" | "cooldown" | "error" | "closing";
//
// interface Opened extends BoxPrize {
//   /** Opened by the player (vs. shown when the round ended). */
//   byPlayer: boolean;
// }
//
// interface NileDailyBonusModalProps {
//   onClose: () => void;
//   /** The round was collected: the new balance and the prize (0 for an empty box). */
//   onClaimed: (balance: number, amount: number) => void;
// }
//
// function safely(play: () => void) {
//   try {
//     play();
//   } catch {
//     /* sound is decoration only */
//   }
// }
//
// /** `el`'s position inside `ancestor`, in layout (design) pixels — unaffected by CSS transforms. */
// function offsetWithin(el: HTMLElement, ancestor: HTMLElement) {
//   let x = 0;
//   let y = 0;
//   let node: HTMLElement | null = el;
//   while (node && node !== ancestor) {
//     x += node.offsetLeft;
//     y += node.offsetTop;
//     node = node.offsetParent as HTMLElement | null;
//   }
//   return { x, y };
// }
//
// export function NileDailyBonusModal({ onClose, onClaimed }: NileDailyBonusModalProps) {
//   const [scale, setScale] = useState(1);
//   const [tall, setTall] = useState(false);
//   const size = tall ? TALL : WIDE;
//   const [phase, setPhase] = useState<Phase>("loading");
//   const [opened, setOpened] = useState<(Opened | null)[]>(() => BOX_STYLES.map(() => null));
//   /** The box the round ended on (gold frame). */
//   const [finalPick, setFinalPick] = useState<number | null>(null);
//   /** The box waiting for the server's answer. */
//   const [waiting, setWaiting] = useState<number | null>(null);
//   const [result, setResult] = useState<{ kind: DailyBonusKind; amount: number } | null>(null);
//   const [retryNote, setRetryNote] = useState(false);
//   const [errorNote, setErrorNote] = useState<string | null>(null);
//   const [nextAt, setNextAt] = useState<number | null>(null);
//   const [now, setNow] = useState(() => Date.now());
//   const overlayRef = useRef<HTMLDivElement>(null);
//   const panelRef = useRef<HTMLDivElement>(null);
//   const confetti = useRef<ConfettiHandle>(null);
//   const timers = useRef<number[]>([]);
//   const later = useCallback((fn: () => void, ms: number) => {
//     timers.current.push(window.setTimeout(fn, ms));
//   }, []);
//   useEffect(() => {
//     const t = timers.current;
//     return () => t.forEach(clearTimeout);
//   }, []);
//
//   // Fit the panel to the overlay's own box (the rotated landscape box on an upright phone).
//   useLayoutEffect(() => {
//     const overlay = overlayRef.current;
//     if (!overlay) return;
//     const fit = () => {
//       const vw = overlay.clientWidth;
//       const vh = overlay.clientHeight;
//       if (!vw || !vh) return;
//       const isTall = vw < 760 && vh > vw;
//       const s = isTall ? TALL : WIDE;
//       setTall(isTall);
//       setScale(Math.min((vw * 0.94) / s.w, (vh * 0.94) / s.h, 1.35));
//     };
//     fit();
//     const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
//     observer?.observe(overlay);
//     window.addEventListener("resize", fit);
//     return () => {
//       observer?.disconnect();
//       window.removeEventListener("resize", fit);
//     };
//   }, []);
//
//   /** A finished round still waiting for COLLECT (e.g. after a refresh): show it all opened. */
//   const showPending = useCallback((p: DailyBonusPending) => {
//     setOpened(p.board.map((b, i) => ({ kind: b.kind, amount: b.amount, byPlayer: i === p.index })));
//     setFinalPick(p.index);
//     setResult({ kind: p.kind, amount: p.amount });
//     setPhase("done");
//   }, []);
//
//   // Load today's round (and any "try again" boxes already opened in it).
//   useEffect(() => {
//     let cancelled = false;
//     getDailyBonusRequest()
//       .then((status) => {
//         if (cancelled) return;
//         if (status.pending) {
//           showPending(status.pending);
//           return;
//         }
//         if (!status.available) {
//           setNextAt(status.nextAvailableAt ? Date.parse(status.nextAvailableAt) : null);
//           setPhase("cooldown");
//           return;
//         }
//         if (status.opened.length) {
//           setOpened((prev) => {
//             const next = [...prev];
//             status.opened.forEach((o) => (next[o.index] = { kind: o.kind, amount: o.amount, byPlayer: true }));
//             return next;
//           });
//           setRetryNote(true);
//         }
//         setPhase("pick");
//       })
//       .catch(() => {
//         if (!cancelled) setPhase("error");
//       });
//     return () => {
//       cancelled = true;
//     };
//   }, [showPending]);
//
//   // Countdown tick while the bonus is locked.
//   useEffect(() => {
//     if (phase !== "cooldown") return;
//     const id = window.setInterval(() => setNow(Date.now()), 1000);
//     return () => window.clearInterval(id);
//   }, [phase]);
//
//   // Focus the first box (keyboard players).
//   useEffect(() => {
//     if (phase === "pick") {
//       panelRef.current?.querySelector<HTMLButtonElement>("button[data-box]:not(:disabled)")?.focus({ preventScroll: true });
//     }
//   }, [phase]);
//
//   const close = useCallback(
//     (after?: () => void) => {
//       setPhase("closing");
//       later(() => {
//         after?.();
//         onClose();
//       }, 280);
//     },
//     [later, onClose]
//   );
//
//   /** ✕, Esc or a click outside close the popup at any time (except while COLLECT is being saved).
//    * Nothing is lost: the server keeps today's round, and a won-but-not-collected prize comes back
//    * the next time the popup opens. */
//   const canDismiss = phase !== "collecting" && phase !== "closing";
//
//   // Escape closes when allowed. Arrow keys stay inside the popup (the lobby carousel listens too).
//   useEffect(() => {
//     const onKey = (e: KeyboardEvent) => {
//       if (e.key === "Escape" && canDismiss) close();
//       if (e.key.startsWith("Arrow") || e.key === "Escape") e.stopImmediatePropagation();
//     };
//     window.addEventListener("keydown", onKey, true);
//     return () => window.removeEventListener("keydown", onKey, true);
//   }, [canDismiss, close]);
//
//   const pick = async (index: number) => {
//     if (phase !== "pick" || opened[index]) return;
//     safely(resumeAudio);
//     safely(playShakeRattle);
//     setPhase("busy");
//     setWaiting(index);
//     setErrorNote(null);
//     const started = Date.now();
//     let answer;
//     try {
//       answer = await pickDailyBonusBoxRequest(index);
//     } catch (err) {
//       setWaiting(null);
//       const data = axios.isAxiosError(err)
//         ? (err.response?.data as { nextAvailableAt?: string; pending?: DailyBonusPending } | undefined)
//         : undefined;
//       if (data?.pending) {
//         showPending(data.pending);
//       } else if (data?.nextAvailableAt) {
//         setNextAt(Date.parse(data.nextAvailableAt));
//         setPhase("cooldown");
//       } else {
//         setErrorNote("Something went wrong — pick again");
//         setPhase("pick");
//       }
//       return;
//     }
//
//     later(() => {
//       setWaiting(null);
//       setOpened((prev) => {
//         const next = [...prev];
//         next[index] = { kind: answer.kind, amount: answer.amount, byPlayer: true };
//         return next;
//       });
//
//       // "Try again": only this box opens; pick another.
//       if (!answer.done) {
//         safely(playBurst);
//         setRetryNote(true);
//         setPhase("pick");
//         return;
//       }
//
//       setFinalPick(index);
//       setResult({ kind: answer.kind, amount: answer.amount });
//       setPhase("revealing");
//
//       if (answer.kind === "prize") {
//         safely(playWinChime);
//         // Confetti from the chosen box, then from the top.
//         const panel = panelRef.current;
//         const boxEl = panel?.querySelectorAll<HTMLElement>("[data-box]")[index];
//         if (panel && boxEl) {
//           const p = offsetWithin(boxEl, panel);
//           later(() => confetti.current?.burst(p.x + boxEl.offsetWidth / 2, p.y + boxEl.offsetHeight * 0.35, 110), 180);
//           later(() => confetti.current?.rain(80), 420);
//         }
//       } else {
//         safely(playBurst);
//       }
//
//       // Then show what was in every other box, one by one, in grid order.
//       const board = answer.board ?? [];
//       let step = 0;
//       board.forEach((box, i) => {
//         if (i === index) return;
//         later(() => {
//           setOpened((prev) => {
//             if (prev[i]) return prev;
//             const next = [...prev];
//             next[i] = { kind: box.kind, amount: box.amount, byPlayer: false };
//             return next;
//           });
//           if (box.kind === "prize") safely(playCoinDing);
//         }, REVEAL_START_MS + step++ * REVEAL_STEP_MS);
//       });
//       later(() => setPhase("done"), REVEAL_START_MS + step * REVEAL_STEP_MS + 250);
//     }, Math.max(0, WAIT_MIN_MS - (Date.now() - started)));
//   };
//
//   /** COLLECT / CLOSE at the end of a round: only now is the prize paid; the popup stays open until
//    * the server confirms it. */
//   const collect = async () => {
//     if (phase !== "done") return;
//     setPhase("collecting");
//     setErrorNote(null);
//     try {
//       const paid = await collectDailyBonusRequest();
//       if (paid.amount > 0) safely(playCoinDing);
//       close(() => onClaimed(paid.balance, paid.amount));
//     } catch (err) {
//       // Already collected (e.g. in another tab): nothing left to wait for.
//       if (axios.isAxiosError(err) && err.response?.status === 409) {
//         close();
//         return;
//       }
//       setErrorNote("Couldn't collect — tap again");
//       setPhase("done");
//     }
//   };
//
//   const closing = phase === "closing";
//   const locked = phase === "cooldown";
//   const roundOver = result !== null;
//   const won = result?.kind === "prize" ? result.amount : 0;
//
//   let subtitle: string;
//   let gold = false;
//   if (phase === "loading") subtitle = "Loading…";
//   else if (phase === "error") subtitle = "Couldn't load the bonus. Please try again later.";
//   else if (locked) subtitle = `Next bonus in ${nextAt ? formatBonusCountdown(nextAt - now) : "--:--:--"}`;
//   else if (errorNote) subtitle = errorNote;
//   else if (roundOver && result.kind === "prize") {
//     subtitle = `You won ${money(result.amount)}!`;
//     gold = true;
//   } else if (roundOver) subtitle = "Empty box… better luck tomorrow!";
//   else if (retryNote) subtitle = "Try again! Pick another box";
//   else subtitle = "Pick a mystery box!";
//
//   // The gold plate at the bottom: COLLECT $x (prize), CLOSE (empty / locked / failed).
//   const showPlate =
//     phase === "done" || phase === "collecting" || locked || phase === "error" || (closing && roundOver);
//   const plateLabel =
//     phase === "collecting" ? "COLLECTING…" : roundOver && won > 0 ? `COLLECT ${money(won)}` : "CLOSE";
//   const onPlate = () => {
//     if (phase === "done") void collect();
//     else if (locked || phase === "error") close();
//   };
//
//   return (
//     <div
//       ref={overlayRef}
//       data-no-sparks
//       className={`np-modal np-serif fixed inset-0 z-50 flex select-none items-center justify-center bg-[#0b0614b8] font-semibold text-[#f7efdc] backdrop-blur-[6px] ${
//         closing ? "animate-[db-fade-out_.28s_ease-in_forwards]" : "animate-[db-fade-in_.25s_ease-out]"
//       }`}
//       onPointerDown={(e) => {
//         if (e.target === e.currentTarget && canDismiss) close();
//       }}
//     >
//       <div style={{ width: size.w, height: size.h, transform: `scale(${scale})` }} className="flex-none">
//         <div
//           ref={panelRef}
//           role="dialog"
//           aria-modal="true"
//           aria-labelledby="np-db-title"
//           aria-describedby="np-db-subtitle"
//           className={`relative h-full w-full rounded-[36px] border-[4px] border-[#f2c766] bg-[radial-gradient(120%_90%_at_50%_40%,#4a2683_0%,#2a1450_45%,#170b2c_100%)] shadow-[0_0_0_2px_#7a4d14,0_0_30px_#ffc76699,0_0_80px_#9b5cff55,inset_0_0_40px_#0009,inset_0_0_0_6px_#ffffff08] ${
//             closing ? "animate-[db-pop-out_.28s_ease-in_forwards]" : "animate-[db-pop-in_.5s_cubic-bezier(.3,1.4,.5,1)]"
//           }`}
//         >
//           {/* Slowly turning light rays */}
//           <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[32px]">
//             <div className="absolute left-1/2 top-1/2 -ml-[700px] -mt-[700px] h-[1400px] w-[1400px] animate-[db-spin_70s_linear_infinite] bg-[repeating-conic-gradient(from_0deg,#c9a6ff1c_0deg_5deg,transparent_5deg_15deg)] [mask-image:radial-gradient(closest-side,#000_15%,transparent_70%)]" />
//             <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_55%,#9b5cff33,transparent)]" />
//           </div>
//
//           {/* Marquee lights along the top and bottom */}
//           <Bulbs className="top-[12px]" count={tall ? 21 : 32} />
//           <Bulbs className="bottom-[12px]" count={tall ? 21 : 32} />
//
//           {/* Winged crest from the game cards */}
//           <img
//             src={NP_IMAGES.crest}
//             alt=""
//             className="pointer-events-none absolute -top-[26px] left-1/2 w-[270px] max-w-none -translate-x-1/2 [filter:drop-shadow(0_3px_4px_#000a)]"
//           />
//
//           {/* Close (only while nothing is at stake) */}
//           {canDismiss && (
//             <button
//               type="button"
//               aria-label="Close"
//               onClick={() => close()}
//               className="absolute right-[22px] top-[26px] z-30 flex h-[48px] w-[48px] items-center justify-center rounded-full border-[2.5px] border-[#f2c766] bg-[#2a1450] text-[26px] leading-none text-[#f8dc9a] shadow-[0_0_10px_#ffc76680] transition-[filter,transform] duration-150 hover:[filter:brightness(1.2)] active:scale-[.94]"
//             >
//               ✕
//             </button>
//           )}
//
//           <Confetti ref={confetti} width={size.w} height={size.h} />
//
//           <div className="relative flex h-full flex-col items-center px-[60px] pt-[60px]">
//             <h2
//               id="np-db-title"
//               className={`np-gold-text m-0 leading-[1] ${tall ? "text-[66px]" : "text-[78px]"} font-semibold tracking-[4px] [filter:drop-shadow(0_3px_0_#5a2e08)_drop-shadow(0_0_14px_#ffb84d88)]`}
//             >
//               DAILY BONUS
//             </h2>
//             <p
//               id="np-db-subtitle"
//               key={subtitle.startsWith("Next bonus") ? "cooldown" : subtitle}
//               className={`m-0 mt-[10px] animate-[db-label-in_.35s_ease-out] text-center text-[30px] leading-none tabular-nums ${
//                 gold ? "text-[#f8dc9a] [text-shadow:0_0_10px_#ffc76699]" : "text-[#f7efdc]"
//               }`}
//             >
//               {subtitle}
//             </p>
//
//             <div className={`grid gap-x-[38px] ${tall ? "mt-[40px] grid-cols-2 gap-y-[34px]" : "mt-[30px] grid-cols-4 gap-y-[16px]"}`}>
//               {BOX_STYLES.map((style, i) => {
//                 const box = opened[i];
//                 return (
//                   <GiftBox
//                     key={style.name}
//                     style={style}
//                     order={i}
//                     prize={box}
//                     picked={finalPick === i}
//                     pickable={phase === "pick" && !box}
//                     dim={locked || phase === "error" || (roundOver && i !== finalPick) || (box?.kind === "retry" && !roundOver)}
//                     waiting={waiting === i}
//                     onPick={() => void pick(i)}
//                   />
//                 );
//               })}
//             </div>
//
//             <div className={`h-[78px] ${tall ? "mt-[44px]" : "mt-[22px]"}`}>
//               {showPlate && (
//                 <button
//                   type="button"
//                   onClick={onPlate}
//                   disabled={phase === "collecting" || closing}
//                   autoFocus
//                   className="relative block h-[140px] w-[360px] animate-[db-collect-in_.45s_cubic-bezier(.3,1.4,.5,1)_both] transition-[filter,transform] duration-200 [filter:drop-shadow(0_0_7px_#ffb84d70)] hover:[filter:brightness(1.08)_drop-shadow(0_0_13px_#ffb84d)] active:scale-[.97] disabled:opacity-90"
//                 >
//                   {/* Same gold plate as the header BUY button; its baked-in label is covered by a matching gold fill. */}
//                   <img src={NP_IMAGES.header.buy} alt="" className="pointer-events-none absolute inset-0 block h-full w-full object-contain" />
//                   <span className="pointer-events-none absolute inset-x-[12%] inset-y-[31%] overflow-hidden rounded-[6px] bg-[radial-gradient(ellipse_at_center,#fdd440_0%,#f9c633_55%,#f3b828_100%)] [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
//                     <span className="absolute inset-y-0 left-0 w-[60px] animate-[db-shine_2.4s_ease-in-out_infinite] bg-[linear-gradient(90deg,transparent,#ffffffaa,transparent)]" />
//                   </span>
//                   <span className="np-display relative flex h-full items-center justify-center whitespace-nowrap text-[30px] font-bold tracking-[1px] text-[#2b1420]">
//                     {plateLabel}
//                   </span>
//                 </button>
//               )}
//             </div>
//           </div>
//         </div>
//       </div>
//     </div>
//   );
// }
//
// function Bulbs({ className, count }: { className: string; count: number }) {
//   return (
//     <div className={`pointer-events-none absolute inset-x-[34px] flex justify-between ${className}`}>
//       {Array.from({ length: count }, (_, i) => (
//         <span
//           key={i}
//           className="block h-[11px] w-[11px] animate-[db-bulb_1s_steps(1,end)_infinite] rounded-full bg-[radial-gradient(circle_at_35%_35%,#fffbe6,#ffd36a_55%,#c8861f)] shadow-[0_0_8px_#ffd36a]"
//           style={{ animationDelay: i % 2 ? "-.5s" : "0s" }}
//         />
//       ))}
//     </div>
//   );
// }
//
export {};
