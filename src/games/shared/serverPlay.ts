import { useEffect, useState } from "react";
import type { AxiosError } from "axios";
import { apiClient } from "../../api/client";
import { jackpotGate } from "./jackpot/jackpotSpin";

/**
 * Games whose results the SERVER decides (backEnd services/gameRounds.ts): the browser only asks for
 * a spin and shows the answer. By the time the answer arrives the win is already in the player's
 * balance, so what's shown is always what's paid — these games send no spin report afterwards.
 *
 * Each spin has its own id. If an answer is lost (bad connection) the same id is asked again and the
 * server gives back the same spin — never a second bet. If it can't be reached at all, the id is kept
 * (also over a page reload) and settled with the server before the next spin.
 */

/** The games that play this way (the others still draw in the browser: shared/houseHold.ts). */
export const SERVER_PLAY_GAMES: ReadonlySet<string> = new Set([
  "top-dollar",
  "cash-machine",
  "gems-deluxe",
  "buffalo-777",
  "crazy-7",
  "crazy-777",
  "crystal-clover",
  "5x-rewind",
  "fortune-luck",
  "fruity-777",
  "gold-bar-7s",
  "life-of-luxury",
  "mega-10x-pay",
  "pancncks-gold",
  "president-45",
  "rubber-duck",
  "shamrock-spin",
  "sizzling-7s",
  "the-finer-thing",
  "vegas-hits",
  "zeus-vs-hades",
  "gem-temple",
  "golden-dragon",
  "hot-7",
  "milky-moolah",
  "luck-shamrock",
  "lucky-777",
  "hexa-keno",
  "super-keno-balls",
  "supernova-keno",
  "ultimate-keno",
]);

/** Waits between tries (ms). */
const RETRY_DELAYS = [400, 1000, 2000, 4000];
const TIMEOUT_MS = 10_000;
/** While a spin is unsettled: how often the server is asked about it. */
const RECOVER_EVERY_MS = 5_000;

/** A spin that didn't happen (or whose answer never came). `balance`: the real one, when known. */
export class PlayFailed extends Error {
  constructor(
    message: string,
    public balance: number | null = null
  ) {
    super(message);
    this.name = "PlayFailed";
  }
}

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  }
}

/** Posts until the server answers. Only for requests that are safe to repeat (they carry an id). */
async function ask<T>(gameId: string, path: string, body: Record<string, unknown>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return (await apiClient.post<T>(`/api/games/${gameId}/${path}`, body, { timeout: TIMEOUT_MS })).data;
    } catch (err) {
      const res = (err as AxiosError<{ error?: string; code?: string; balance?: number }>).response;
      const refused = !!res && (res.status < 500 || res.data?.code === "MAINTENANCE");
      if (refused) throw new PlayFailed(res.data?.error ?? "Spin failed", typeof res.data?.balance === "number" ? res.data.balance : null);
      if (attempt >= RETRY_DELAYS.length) throw err;
      await wait(RETRY_DELAYS[attempt]);
    }
  }
}

// --- The spin still waiting for its answer ---------------------------------------------------------

const unsettledKey = (gameId: string) => `texas-slots-unsettled-spin-${gameId}`;
const unsettled = new Map<string, string>();

function readUnsettled(gameId: string): string | null {
  try {
    return localStorage.getItem(unsettledKey(gameId)) ?? unsettled.get(gameId) ?? null;
  } catch {
    return unsettled.get(gameId) ?? null;
  }
}

function keepUnsettled(gameId: string, spinId: string | null): void {
  if (spinId) unsettled.set(gameId, spinId);
  else unsettled.delete(gameId);
  try {
    if (spinId) localStorage.setItem(unsettledKey(gameId), spinId);
    else localStorage.removeItem(unsettledKey(gameId));
  } catch {
    /* storage unavailable: kept in memory */
  }
}

interface Recovered {
  balance: number;
  /** A bonus left open earlier (page closed), now paid. */
  bonusPaid: number;
  /** The unsettled spin, if the server had played it. */
  spin: { bet: number; win: number } | null;
}

/** Spins asked for so far: a recovery that a spin overtook doesn't touch the balance. */
let spinsAsked = 0;
let asking = false;

async function recover(gameId: string): Promise<Recovered> {
  const spinId = readUnsettled(gameId);
  const result = await ask<Recovered>(gameId, "recover", spinId ? { spinId } : {});
  if (spinId && readUnsettled(gameId) === spinId) keepUnsettled(gameId, null);
  const won = Math.round((result.bonusPaid + (result.spin?.win ?? 0)) * 100) / 100;
  if (won > 0) showPlayNotice(`Your last round paid $${won.toFixed(2)}`);
  return result;
}

// --- What the games call -----------------------------------------------------------------------------

/** Plays one spin: the server takes the bet, decides the result and pays it, then answers. `extra`: the
 * game's own choices (Keno numbers, a bought feature, …). */
export async function playOnServer<T>(gameId: string, betAmount: number, extra: Record<string, unknown> = {}): Promise<T> {
  // a jackpot congratulations card showing: this spin waits until it's collected
  await jackpotGate(gameId);
  asking = true;
  spinsAsked += 1;
  try {
    if (readUnsettled(gameId)) await recover(gameId);
    const spinId = newId();
    keepUnsettled(gameId, spinId);
    const result = await ask<T>(gameId, "play", { ...extra, spinId, betAmount });
    keepUnsettled(gameId, null);
    return result;
  } catch (err) {
    if (err instanceof PlayFailed) {
      keepUnsettled(gameId, null); // refused: it never happened
      throw err;
    }
    throw new PlayFailed("Connection lost. Your balance will update when you're back online.");
  } finally {
    asking = false;
  }
}

/** The next bonus offer. `from` = the offer number on screen. */
export function nextBonusOffer<T>(gameId: string, bonusId: string, from: number): Promise<T> {
  return ask<T>(gameId, "bonus/next", { bonusId, from });
}

/** Takes the bonus offer on screen — or, in a game where the player picks a feature, feature `choice`
 * (the answer then also says what the feature plays). */
export function takeBonusOffer<T = unknown>(gameId: string, bonusId: string, choice?: number): Promise<T & { winAmount: number; balance: number }> {
  return ask(gameId, "bonus/take", choice === undefined ? { bonusId } : { bonusId, choice });
}

// --- Rounds with free spins ----------------------------------------------------------------------------

const cents = (n: number) => Math.round(n * 100) / 100;

/** One spin of a round as the server sends it: `paid` is what it adds to the balance. */
export interface ServerSpin {
  paid: number;
}

interface RoundAnswer<S> {
  /** The paid spin, then every free spin of the round it starts (missing in a game with no such rounds). */
  spins?: S[];
  /** All of it together. */
  winAmount: number;
  /** After all of it (it's already paid). */
  balance: number;
  /** An old Player Reward, paid with this spin. */
  rewardPaid: number;
  bonusId?: string;
}

/**
 * The server plays a paid spin's whole free-spins round with it and pays it at once; the game shows the
 * spins one by one. `paid` asks for the paid spin and keeps the round's free spins; `free` gives the next
 * one. Each comes with the balance to show after it, so the balance counts up with the spins and ends
 * at exactly what the server paid.
 */
export function roundPlayer<S extends ServerSpin>(gameId: string) {
  let queue: S[] = [];
  return {
    async paid(betAmount: number, extra?: Record<string, unknown>): Promise<S & { balance: number; bonusId?: string }> {
      queue = [];
      const answer = await playOnServer<RoundAnswer<S>>(gameId, betAmount, extra);
      // a game without free-spins rounds (Fortune Luck) answers with the one spin itself, not a list
      const spins = Array.isArray(answer.spins) ? answer.spins : [{ ...answer, paid: answer.winAmount } as unknown as S];
      const [first, ...rest] = spins;
      queue = rest;
      if (answer.rewardPaid > 0) showPlayNotice(`Player reward: +$${answer.rewardPaid.toFixed(2)}`);
      const later = rest.reduce((sum, s) => sum + s.paid, 0);
      return { ...first, balance: cents(answer.balance - later), ...(answer.bonusId ? { bonusId: answer.bonusId } : {}) };
    },
    /** The round's next free spin (already paid: `currentBalance` is the balance shown before it). */
    free(currentBalance: number): S & { balance: number } {
      const spin = queue.shift();
      if (!spin) throw new PlayFailed("This round has no more free spins.");
      return { ...spin, balance: cents(currentBalance + spin.paid) };
    },
    /** Free spins still to show. */
    get left(): number {
      return queue.length;
    },
    /** The rest of the round, all at once (for a game that plays it as one sequence). */
    takeAll(): S[] {
      const all = queue;
      queue = [];
      return all;
    },
    reset(): void {
      queue = [];
    },
  };
}

// --- Notices -------------------------------------------------------------------------------------------

const NOTICE_MS = 6000;
const noticeListeners = new Set<(text: string) => void>();
export function showPlayNotice(text: string): void {
  noticeListeners.forEach((fn) => fn(text));
}

/**
 * For the game page (pages/GamePage.tsx): when a server-played game opens (and while a spin is
 * unsettled) settles with the server what was left open and sets the real balance. `gameId` null: not
 * such a game (or nobody signed in). Returns the text to show the player, if any.
 */
export function useServerPlay(gameId: string | null, setBalance: (balance: number) => void): string | null {
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let hide = 0;
    const show = (text: string) => {
      setNotice(text);
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setNotice(null), NOTICE_MS);
    };
    noticeListeners.add(show);
    return () => {
      noticeListeners.delete(show);
      window.clearTimeout(hide);
    };
  }, []);

  useEffect(() => {
    if (!gameId) return;
    let cancelled = false;
    let running = false;
    const settle = async () => {
      if (running || asking) return;
      running = true;
      const before = spinsAsked;
      try {
        const { balance } = await recover(gameId);
        if (!cancelled && spinsAsked === before) setBalance(balance);
      } catch {
        /* still offline: tried again below, or before the next spin */
      } finally {
        running = false;
      }
    };
    void settle();
    const timer = window.setInterval(() => {
      if (readUnsettled(gameId)) void settle();
    }, RECOVER_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [gameId, setBalance]);

  return notice;
}
