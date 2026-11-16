// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { useEffect, useRef, useState, type RefObject } from "react";
// import { GameCard, type NpGame } from "./GameCard";
// import { CARD_GAP, isRotated, type StageLayout } from "./useStageLayout";
//
// const DRAG_THRESHOLD = 6;
// const GLIDE_MS = 380;
// const WHEEL_DELTA = 40;
// const WHEEL_PAUSE_MS = 260;
//
// interface DragState {
//   pointerId: number;
//   /** The page is drawn turned 90° (upright phone): its horizontal axis is the screen's vertical. */
//   rotated: boolean;
//   startX: number;
//   startOffset: number;
//   moved: boolean;
//   lastX: number;
//   lastTime: number;
//   velocity: number;
// }
//
// interface CarouselProps {
//   cards: NpGame[];
//   layout: StageLayout;
//   stageRef: RefObject<HTMLDivElement>;
//   onSelect: (game: NpGame) => void;
// }
//
// /** Moves with mouse drag, thumb swipe, mouse wheel or trackpad, and the arrow keys. */
// export function Carousel({ cards, layout, stageRef, onSelect }: CarouselProps) {
//   const deckRef = useRef<HTMLDivElement>(null);
//   const trackRef = useRef<HTMLDivElement>(null);
//   const layoutRef = useRef(layout);
//   const countRef = useRef(cards.length);
//   const offset = useRef(0);
//   const goal = useRef(0);
//   const frame = useRef(0);
//   const drag = useRef<DragState | null>(null);
//   const justDragged = useRef(false);
//   const [pressedIndex, setPressedIndex] = useState<number | null>(null);
//   const [dragging, setDragging] = useState(false);
//
//   const maxOffset = () => {
//     const { tall, cardScale, startX, width, pitch } = layoutRef.current;
//     const count = countRef.current;
//     if (tall) return Math.max(0, (count - 1) * pitch);
//     return Math.max(0, ((count * pitch - CARD_GAP) * cardScale + 2 * startX - width) / cardScale);
//   };
//   const clamp = (value: number) => Math.max(0, Math.min(maxOffset(), value));
//
//   const paint = () => {
//     const { startX, cardScale } = layoutRef.current;
//     if (trackRef.current) {
//       trackRef.current.style.transform = `translate(${startX - cardScale * offset.current}px, 0) scale(${cardScale})`;
//     }
//   };
//
//   const glide = (to: number) => {
//     cancelAnimationFrame(frame.current);
//     if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
//       offset.current = to;
//       paint();
//       return;
//     }
//     const from = offset.current;
//     const startedAt = performance.now();
//     const tick = (now: number) => {
//       const progress = Math.min(1, (now - startedAt) / GLIDE_MS);
//       offset.current = from + (to - from) * (1 - (1 - progress) ** 3);
//       paint();
//       if (progress < 1) frame.current = requestAnimationFrame(tick);
//     };
//     tick(startedAt);
//   };
//
//   const snapTo = (position: number) => {
//     goal.current = clamp(Math.round(position) * layoutRef.current.pitch);
//     glide(goal.current);
//   };
//
//   const step = (cardsToMove: number) => {
//     const from = drag.current ? offset.current : goal.current;
//     snapTo(from / layoutRef.current.pitch + cardsToMove);
//   };
//
//   // Re-place the cards whenever the screen size or the game list changes.
//   layoutRef.current = layout;
//   countRef.current = cards.length;
//   useEffect(() => {
//     goal.current = clamp(goal.current);
//     offset.current = goal.current;
//     paint();
//     // eslint-disable-next-line react-hooks/exhaustive-deps
//   }, [layout, cards.length]);
//
//   useEffect(() => {
//     const stage = stageRef.current;
//     const deck = deckRef.current;
//     if (!stage || !deck) return;
//     const axis = (event: PointerEvent, rotated: boolean) => (rotated ? event.clientY : event.clientX);
//
//     const onPointerDown = (event: PointerEvent) => {
//       if (event.button) return;
//       cancelAnimationFrame(frame.current);
//       const card = (event.target as Element).closest<HTMLElement>("[data-card-index]");
//       setPressedIndex(card ? Number(card.dataset.cardIndex) : null);
//       const rotated = isRotated(stage.parentElement);
//       drag.current = {
//         pointerId: event.pointerId,
//         rotated,
//         startX: axis(event, rotated),
//         startOffset: offset.current,
//         moved: false,
//         lastX: axis(event, rotated),
//         lastTime: event.timeStamp,
//         velocity: 0,
//       };
//     };
//
//     const onPointerMove = (event: PointerEvent) => {
//       const state = drag.current;
//       if (!state || event.pointerId !== state.pointerId) return;
//       const x = axis(event, state.rotated);
//       const dx = x - state.startX;
//       if (!state.moved) {
//         if (Math.abs(dx) < DRAG_THRESHOLD) return;
//         state.moved = true;
//         setPressedIndex(null);
//         setDragging(true);
//         try {
//           stage.setPointerCapture(event.pointerId);
//         } catch {
//           // The pointer has already ended, so there is nothing to capture.
//         }
//       }
//       const elapsed = event.timeStamp - state.lastTime;
//       if (elapsed > 0) state.velocity = (x - state.lastX) / elapsed;
//       state.lastX = x;
//       state.lastTime = event.timeStamp;
//       const { scale, cardScale } = layoutRef.current;
//       const wanted = state.startOffset - dx / scale / cardScale;
//       const limited = clamp(wanted);
//       offset.current = limited + (wanted - limited) * 0.3;
//       paint();
//     };
//
//     const onPointerEnd = (event: PointerEvent) => {
//       const state = drag.current;
//       if (!state || event.pointerId !== state.pointerId) return;
//       setPressedIndex(null);
//       drag.current = null;
//       if (!state.moved) {
//         snapTo(offset.current / layoutRef.current.pitch);
//         return;
//       }
//       setDragging(false);
//       justDragged.current = true;
//       window.setTimeout(() => {
//         justDragged.current = false;
//       }, 0);
//       const fling = event.timeStamp - state.lastTime > 80 ? 0 : Math.max(-1, Math.min(1, -state.velocity * 0.5));
//       snapTo(offset.current / layoutRef.current.pitch + fling);
//     };
//
//     // A drag that ends on a card must not count as a click.
//     const onClickCapture = (event: MouseEvent) => {
//       if (justDragged.current) {
//         event.stopPropagation();
//         event.preventDefault();
//       }
//     };
//     const onDragStart = (event: DragEvent) => event.preventDefault();
//
//     let wheelTotal = 0;
//     let lastWheelStep = 0;
//     const onWheel = (event: WheelEvent) => {
//       event.preventDefault();
//       const now = performance.now();
//       if (now - lastWheelStep < WHEEL_PAUSE_MS) return;
//       wheelTotal += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
//       if (Math.abs(wheelTotal) >= WHEEL_DELTA) {
//         step(Math.sign(wheelTotal));
//         wheelTotal = 0;
//         lastWheelStep = now;
//       }
//     };
//
//     const onKeyDown = (event: KeyboardEvent) => {
//       // not while typing (the login popup's fields)
//       const target = event.target as HTMLElement | null;
//       if (target?.closest?.("input, textarea, select, [contenteditable]")) return;
//       if (event.key === "ArrowLeft") step(-1);
//       if (event.key === "ArrowRight") step(1);
//     };
//
//     deck.addEventListener("pointerdown", onPointerDown);
//     stage.addEventListener("pointermove", onPointerMove);
//     stage.addEventListener("pointerup", onPointerEnd);
//     stage.addEventListener("pointercancel", onPointerEnd);
//     stage.addEventListener("click", onClickCapture, true);
//     stage.addEventListener("dragstart", onDragStart);
//     stage.addEventListener("wheel", onWheel, { passive: false });
//     window.addEventListener("keydown", onKeyDown);
//     return () => {
//       cancelAnimationFrame(frame.current);
//       deck.removeEventListener("pointerdown", onPointerDown);
//       stage.removeEventListener("pointermove", onPointerMove);
//       stage.removeEventListener("pointerup", onPointerEnd);
//       stage.removeEventListener("pointercancel", onPointerEnd);
//       stage.removeEventListener("click", onClickCapture, true);
//       stage.removeEventListener("dragstart", onDragStart);
//       stage.removeEventListener("wheel", onWheel);
//       window.removeEventListener("keydown", onKeyDown);
//     };
//     // The handlers read current values through refs, so they only attach once.
//     // eslint-disable-next-line react-hooks/exhaustive-deps
//   }, [stageRef]);
//
//   return (
//     <div
//       ref={deckRef}
//       className={`absolute inset-x-0 top-[calc(var(--deckY)-24px)] h-[calc((var(--ch,590px)+2px)*var(--k)+48px)] touch-none ${
//         dragging ? "cursor-grabbing" : "cursor-grab"
//       }`}
//     >
//       <div ref={trackRef} className="absolute left-0 top-6 flex origin-top-left gap-4 will-change-transform">
//         {cards.map((game, index) => (
//           <GameCard
//             key={game.slug}
//             game={game}
//             index={index}
//             pressed={pressedIndex === index}
//             dragging={dragging}
//             onSelect={onSelect}
//           />
//         ))}
//       </div>
//     </div>
//   );
// }
//
export {};
