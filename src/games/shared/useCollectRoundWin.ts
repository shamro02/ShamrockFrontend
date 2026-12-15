import { MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { COUNT_UP_MS } from "./useCountUp";

/** How long the round's total sits in the WIN box before it's added to the balance — just past
 * the WIN box's count-up, so the balance moves once WIN has landed. */
export const ROUND_WIN_CREDIT_DELAY_MS = COUNT_UP_MS + 200;

/**
 * The last step of a free games / free spins round, the same in every game:
 *   1. during the round, wins only add up in the round's counter (top of the screen);
 *   2. the round ends → its total shows on the end card, counting up;
 *   3. the card is closed → `collect(total)`: the total shows in the controller's WIN box;
 *   4. ROUND_WIN_CREDIT_DELAY_MS later the whole total is added to the balance, in one go.
 *
 * `collecting` is true between 3 and 4 — the game must not start a spin meanwhile (its balance
 * would be computed without the round's total), so add it to the SPIN / autoplay guards
 * (`collectingRef` is the same flag, for checks inside callbacks that shouldn't re-create).
 * A game whose WIN box already shows the total when the card closes passes `creditDelayMs` 0: the
 * balance starts counting on the click.
 * Leaving the game in that window still credits the total immediately, so it's never lost.
 */
export function useCollectRoundWin(
  setWinAmount: (amount: number) => void,
  setBalance: (balance: number) => void,
  balanceRef: MutableRefObject<number>,
  creditDelayMs = ROUND_WIN_CREDIT_DELAY_MS
) {
  const [collecting, setCollectingState] = useState(false);
  const collectingRef = useRef(false);
  const setCollecting = useCallback((value: boolean) => {
    collectingRef.current = value;
    setCollectingState(value);
  }, []);
  const pendingRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const setBalanceRef = useRef(setBalance);
  setBalanceRef.current = setBalance;

  const credit = useCallback(() => {
    timerRef.current = null;
    const total = pendingRef.current;
    pendingRef.current = 0;
    if (total > 0) setBalanceRef.current(Math.round((balanceRef.current + total) * 100) / 100);
    setCollecting(false);
  }, [balanceRef, setCollecting]);

  const collect = useCallback(
    (total: number) => {
      const amount = Math.round(total * 100) / 100;
      setWinAmount(amount);
      if (amount <= 0) return;
      pendingRef.current = Math.round((pendingRef.current + amount) * 100) / 100;
      if (creditDelayMs <= 0) {
        credit();
        return;
      }
      setCollecting(true);
      if (timerRef.current === null) timerRef.current = window.setTimeout(credit, creditDelayMs);
    },
    [setWinAmount, credit, setCollecting, creditDelayMs]
  );

  // Leaving the game before the credit landed: credit it now.
  useEffect(
    () => () => {
      if (timerRef.current === null) return;
      window.clearTimeout(timerRef.current);
      credit();
    },
    [credit]
  );

  return { collecting, collectingRef, collect };
}
