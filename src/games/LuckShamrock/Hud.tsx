import type { Controls } from "./client/game";
import { symbolUrl } from "./client/files";
import { STAGE_H, STAGE_W, type Placement } from "./client/layout";
import { SPECIAL_SYMBOLS, SYMBOL_NAMES } from "./math";

const TITLE_FONT = "'Lilita One', 'Arial Black', Arial, sans-serif";
const outlined = (color: string, edge: string, width: number) => ({ color, WebkitTextStroke: `${width}px ${edge}`, paintOrder: "stroke fill" }) as const;

/** What's written over the reels: the message line, and in the Free Games their count and Special Symbols.
 * Laid out in the stage's own pixels, then placed where the stage is (`at`). */
export function Hud({ controls: { message, free }, at }: { controls: Controls; at: Placement }) {
  return (
    <div
      className="pointer-events-none absolute left-0 top-0 z-10"
      style={{ width: STAGE_W, height: STAGE_H, transform: `translate(${at.x}px, ${at.y}px) scale(${at.scale})`, transformOrigin: "0 0", fontFamily: TITLE_FONT }}
    >
      {free && (
        <>
          <p role="status" className="absolute flex items-center justify-center gap-4 whitespace-nowrap" style={{ left: 156, width: 1524, top: 36, height: 64, fontSize: 52, letterSpacing: 2, ...outlined("#5fe03a", "#06330c", 10) }}>
            FREE GAME <b style={{ fontSize: 62, fontWeight: 400, ...outlined("#ffd22e", "#6b2b02", 10) }}>{free.played}</b> OF <b style={{ fontSize: 62, fontWeight: 400, ...outlined("#ffd22e", "#6b2b02", 10) }}>{free.total}</b>
          </p>
          <aside className="absolute" style={{ left: 1766, width: 146, top: 120 }}>
            <h2 className="text-center" style={{ fontSize: 30, lineHeight: "31px", ...outlined("#5fe03a", "#06330c", 6) }}>
              Special
              <br />
              Symbols
            </h2>
            <ol className="mt-2 grid gap-[7px] rounded-[10px] p-2" style={{ border: "4px solid #8a5206", background: "linear-gradient(90deg, #ffd23e, #fff3a0 50%, #e9a917)", boxShadow: "0 0 0 3px #1f7a2c" }}>
              {Array.from({ length: SPECIAL_SYMBOLS }, (_, i) => {
                const id = free.specials[i];
                return (
                  <li key={i} className="grid h-[106px] place-items-center overflow-hidden rounded-md" style={{ background: "#0b0f0a" }}>
                    {id ? <img src={symbolUrl(id)} alt={SYMBOL_NAMES[id]} draggable={false} className="h-[96px] w-[116px] object-contain" /> : <span style={{ fontSize: 76, ...outlined("#ffd22e", "#7a3a02", 7) }}>?</span>}
                  </li>
                );
              })}
            </ol>
          </aside>
        </>
      )}
      <p aria-live="polite" className="absolute text-center text-white" style={{ left: 518, width: 800, top: 896, fontSize: 34, lineHeight: "38px", ...outlined("#ffffff", "#06200c", 7) }}>
        {message}
      </p>
    </div>
  );
}
