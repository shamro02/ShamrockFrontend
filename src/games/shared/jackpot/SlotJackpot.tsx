import { useEffect, useRef, useState } from "react";
import { collectJackpot } from "../../../api/spinLogQueue";
import type { JackpotClaimResult, JackpotPending, JackpotTierKey } from "./jackpotApi";
import { TEST_JACKPOT_SHOW, setJackpotActive } from "./jackpotSpin";
import { JackpotWinCard, type JackpotCardTheme } from "./JackpotWinCard";

/** After a spin ends, the card waits this long — so the spin's own result / pattern shows first. */
const AFTER_SPIN_MS = 2000;
const TIER_LABEL: Record<JackpotTierKey, string> = { jackpot: "Jackpot", major: "Major", minor: "Minor", mini: "Mini" };

type Card = { hitId: string | null; tier: JackpotTierKey; label: string; amount: number };

/**
 * A slot game's jackpot win (shared/jackpot/jackpotSpin.ts): when the jackpot picks this player
 * (`pending`, from the jackpot stream), the congratulations card shows without a spin — at once, or
 * if a spin is playing (`busy`), once it has ended and AFTER_SPIN_MS later, so its own result shows
 * first. The card stays until the player clicks it; that claims the jackpot (the server pays it) and
 * adds it to the balance. Until then the game's next spin waits.
 */
export function SlotJackpot({
  gameId,
  busy,
  pending,
  takePending,
  claim,
  theme,
}: {
  gameId: string;
  /** A spin is playing. */
  busy: boolean;
  pending: JackpotPending | null;
  takePending: () => JackpotPending | null;
  claim: (hitId: string) => Promise<JackpotClaimResult | null>;
  theme?: JackpotCardTheme;
}) {
  const [queued, setQueued] = useState<Card | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  /** A spin was playing since the win was queued: the card waits AFTER_SPIN_MS once it ends. */
  const spunRef = useRef(false);
  const wasBusyRef = useRef(busy);

  // the jackpot picked this player: hold the next spin, queue the card
  useEffect(() => {
    if (!pending || queued || card) return;
    const hit = takePending();
    if (!hit) return;
    const tier = (hit.tier in TIER_LABEL ? hit.tier : "mini") as JackpotTierKey;
    setJackpotActive(gameId, true);
    spunRef.current = busy;
    setQueued({ hitId: hit.hitId, tier, label: hit.label || TIER_LABEL[tier], amount: hit.amount });
  }, [pending, queued, card, takePending, gameId, busy]);

  // TEST_JACKPOT_SHOW: every spin that ends queues a $0 card (MINI or MINOR)
  useEffect(() => {
    const ended = wasBusyRef.current && !busy;
    wasBusyRef.current = busy;
    if (!TEST_JACKPOT_SHOW || !ended || queued || card) return;
    const tier: JackpotTierKey = Math.random() < 0.5 ? "minor" : "mini";
    setJackpotActive(gameId, true);
    spunRef.current = true;
    setQueued({ hitId: null, tier, label: TIER_LABEL[tier], amount: 0 });
  }, [busy, queued, card, gameId]);

  useEffect(() => {
    if (busy && queued) spunRef.current = true;
  }, [busy, queued]);

  // show the card: no spin playing — after AFTER_SPIN_MS if one played since the win came in
  useEffect(() => {
    if (!queued || card || busy) return;
    const id = window.setTimeout(
      () => {
        setCard(queued);
        setQueued(null);
      },
      spunRef.current ? AFTER_SPIN_MS : 0
    );
    return () => window.clearTimeout(id);
  }, [queued, card, busy]);

  // leaving the game: the next spin isn't held any more (an unclaimed hit is offered again next time)
  useEffect(() => () => setJackpotActive(gameId, false), [gameId]);

  const collect = async () => {
    const c = card;
    if (!c) return;
    if (c.hitId) {
      const paid = await claim(c.hitId);
      // paid: it lands in the balance now (a payout that failed waits for the admin's Retry)
      if (paid && paid.amount > 0) collectJackpot(paid.amount);
    }
    setCard(null);
    setJackpotActive(gameId, false);
  };

  return card ? (
    <JackpotWinCard tier={card.tier} label={card.label} amount={card.amount} onCollect={() => void collect()} theme={theme} autoCollect={false} />
  ) : null;
}
