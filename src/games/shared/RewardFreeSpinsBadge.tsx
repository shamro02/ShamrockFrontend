import { createPortal } from "react-dom";

/**
 * "FREE SPINS 3 / 10" — shown while a Player Reward's free spins play in a game that has no free
 * spins feature of its own (see shared/playerReward.ts's RewardFreeSpins). Rendered on the page,
 * top centre, above the game.
 */
export function RewardFreeSpinsBadge({ left, total }: { left: number; total: number }) {
  const played = Math.min(total, total - left + 1);
  return createPortal(
    <div
      className="pointer-events-none fixed left-1/2 top-3 z-[60] -translate-x-1/2 whitespace-nowrap rounded-full border-2 border-yellow-300 px-6 py-1.5 text-center text-lg font-black tracking-wide text-white sm:text-2xl"
      style={{
        background: "linear-gradient(180deg, #7b2ff7 0%, #4a12a8 100%)",
        boxShadow: "0 0 18px 4px rgba(255, 215, 64, 0.55)",
        textShadow: "0 2px 3px rgba(0,0,0,0.7)",
      }}
    >
      FREE SPINS {played} / {total}
    </div>,
    document.body
  );
}
