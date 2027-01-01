import { useEffect } from "react";
import { getBalanceRequest } from "./userApi";
import { useAuth } from "../context/AuthContext";
import { liveConnected, onLive, onLiveConnect } from "./liveSocket";

/**
 * Keeps the signed-in player's balance live while the page that calls it is open (the home page):
 * the server pushes every balance change made outside a spin — a Vendor adding or redeeming balance,
 * an approved withdrawal, the daily bonus — over the page's live connection (api/liveSocket.ts) and
 * the header updates at once. On opening and after every reconnect the balance is fetched once too,
 * so a change made while the connection was down isn't missed. Games don't use it: they keep their
 * own balance while spins are in flight (and the dashboard can't change it while a player is in a game).
 */
export function usePlayerBalanceStream(): void {
  const { user, setBalance } = useAuth();
  const playerId = user?.role === "user" ? user.id : null;

  useEffect(() => {
    if (!playerId) return;
    let stopped = false;
    // Counts the live "balance" pushes: a fetch that was already on its way when a push arrived
    // carries an older figure, so its answer is dropped instead of undoing the push (that was the
    // "counts up to the deposit, then falls back to 0.00" bug).
    let pushes = 0;
    const sync = () => {
      const seenPushes = pushes;
      return getBalanceRequest()
        .then((b) => {
          if (!stopped && seenPushes === pushes) setBalance(b);
        })
        .catch(() => {
          /* keep what's shown */
        });
    };
    const offBalance = onLive<{ newBalance?: unknown }>("balance", (e) => {
      const b = e?.newBalance;
      if (typeof b === "number" && Number.isFinite(b)) {
        pushes += 1;
        setBalance(b);
      }
    });
    // fetched once now if already connected, else when it connects — and after every reconnect
    const offConnect = onLiveConnect(() => void sync());
    if (liveConnected()) void sync();
    return () => {
      stopped = true;
      offBalance();
      offConnect();
    };
  }, [playerId, setBalance]);
}
