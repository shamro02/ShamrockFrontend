// NilePlay lobby — COMMENTED OUT (not used). /home2 renders Home2Page again.
// import { useLayoutEffect, useState, type RefObject } from "react";
//
// const DESIGN_WIDTH = 1920;
// const DESIGN_HEIGHT = 861;
// const PHONE_WIDTH = 840;
// const FOOTER_SPACE = 118;
//
// /** Card width on the upright-phone layout (one card at a time); wider screens size it so that
//  * VISIBLE_CARDS fit across. */
// export const CARD_WIDTH = 272;
// export const CARD_HEIGHT = 590;
// export const CARD_GAP = 16;
// /** Cards across the screen on wide layouts: five full cards and 30% of the sixth. */
// export const VISIBLE_CARDS = 5.3;
// const SIDE_MARGIN = 40;
// /** Empty space between the header and the cards, and between the cards and the footer — each a
//  * share of the room between header and footer (the cards get the rest, 76%). */
// const DECK_GAP = 0.12;
//
// export interface StageLayout {
//   tall: boolean;
//   /** Stage width in design units. */
//   width: number;
//   /** Design units to screen pixels. */
//   scale: number;
//   /** Card size multiplier inside the carousel. */
//   cardScale: number;
//   /** Card width in card units (before cardScale), and card width + gap. */
//   cardWidth: number;
//   pitch: number;
//   /** Left offset of the first card. */
//   startX: number;
// }
//
// /**
//  * Scales the fixed 1920-wide design to fit any screen. The stage is measured and styled directly
//  * so the header's real height is known before the cards are placed.
//  *
//  * Sizes come from the viewport element's own box (clientWidth/Height), not the window: on a phone
//  * held upright in a browser that CSS-rotates the page into landscape (.force-landscape-page), that
//  * box is the rotated, landscape-shaped one.
//  */
// export function useStageLayout(
//   viewportRef: RefObject<HTMLDivElement>,
//   stageRef: RefObject<HTMLDivElement>,
//   headerRef: RefObject<HTMLElement>
// ): StageLayout {
//   const [layout, setLayout] = useState<StageLayout>({
//     tall: false,
//     width: DESIGN_WIDTH,
//     scale: 1,
//     cardScale: 1,
//     cardWidth: CARD_WIDTH,
//     pitch: CARD_WIDTH + CARD_GAP,
//     startX: SIDE_MARGIN,
//   });
//
//   useLayoutEffect(() => {
//     function fit() {
//       const viewport = viewportRef.current;
//       const stage = stageRef.current;
//       const header = headerRef.current;
//       if (!viewport || !stage || !header) return;
//
//       const vw = viewport.clientWidth;
//       const vh = viewport.clientHeight;
//       if (!vw || !vh) return;
//       const tall = vw < 760 && vh > vw;
//
//       let width: number;
//       let height: number;
//       let scale: number;
//       if (tall) {
//         width = PHONE_WIDTH;
//         scale = vw / width;
//         height = vh / scale;
//       } else {
//         scale = Math.min(vw / DESIGN_WIDTH, vh / DESIGN_HEIGHT);
//         width = vw / scale;
//         height = vh / scale;
//       }
//
//       stage.classList.toggle("np-tall", tall);
//       stage.style.width = `${width}px`;
//       stage.style.height = `${height}px`;
//       stage.style.transform = `scale(${scale})`;
//
//       // Card height: the cards fill the middle of the room between header and footer, with
//       // DECK_GAP (12%) empty above and below.
//       const headerHeight = header.offsetHeight;
//       const free = height - headerHeight - FOOTER_SPACE;
//       const gap = free * DECK_GAP;
//       const cardHeight = CARD_HEIGHT;
//       const bandScale = Math.max(0.1, (free - 2 * gap) / (cardHeight + 2));
//       const cardScale = tall ? Math.min(1.5, bandScale) : bandScale;
//       const deckY = headerHeight + gap;
//
//       // Card width: wide layouts fit VISIBLE_CARDS (5.3) across, from the left margin to the right
//       // edge (5 gaps between the visible cards); the upright phone shows one centered card.
//       const cardWidth = tall
//         ? CARD_WIDTH
//         : Math.max(120, ((width - SIDE_MARGIN) / cardScale - Math.floor(VISIBLE_CARDS) * CARD_GAP) / VISIBLE_CARDS);
//
//       stage.style.setProperty("--k", String(cardScale));
//       stage.style.setProperty("--ch", `${cardHeight}px`);
//       stage.style.setProperty("--cw", `${cardWidth}px`);
//       stage.style.setProperty("--deckY", `${deckY}px`);
//
//       setLayout({
//         tall,
//         width,
//         scale,
//         cardScale,
//         cardWidth,
//         pitch: cardWidth + CARD_GAP,
//         startX: tall ? (width - cardWidth * cardScale) / 2 : SIDE_MARGIN,
//       });
//     }
//
//     fit();
//     // the viewport's box also changes without a window resize (rotation class, mobile bars)
//     const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
//     if (viewportRef.current) observer?.observe(viewportRef.current);
//     window.addEventListener("resize", fit);
//     return () => {
//       observer?.disconnect();
//       window.removeEventListener("resize", fit);
//     };
//   }, [viewportRef, stageRef, headerRef]);
//
//   return layout;
// }
//
// /** True when `el` is drawn turned 90° (a CSS-rotated landscape page on an upright phone): its own
//  * box is landscape but it covers a portrait area of the screen. */
// export function isRotated(el: HTMLElement | null): boolean {
//   if (!el) return false;
//   const r = el.getBoundingClientRect();
//   return el.clientWidth > el.clientHeight && r.width < r.height;
// }
//
export {};
