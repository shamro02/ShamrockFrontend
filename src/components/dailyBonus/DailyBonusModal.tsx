import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import axios from "axios";
import {
  collectDailyBonusRequest,
  getDailyBonusRequest,
  pickDailyBonusBoxRequest,
  type DailyBonusPending,
  type DailyBonusKind,
} from "../../api/userApi";
import {
  playBurst,
  playCoinDing,
  playShakeRattle,
  playWinChime,
  resumeAudio,
} from "../../games/shared/sound/soundEngine";
import { GiftBox, LockBadge } from "./GiftBox";
import "./DailyBonus.css";

/**
 * Daily Bonus popup: 8 mystery boxes (2 rows of 4) — 3 hold a prize, 3 are empty, 2 say
 * "try again". The board lives on the server (/api/users/daily-bonus); this only shows what the
 * server says each opened box held.
 *  - "Try again": only that box opens, the player picks another.
 *  - Prize / empty: the round ends, the picked box opens, then every other box is revealed too.
 * The prize goes into the balance only when the player presses COLLECT (the popup can't be closed
 * before that — a refresh brings the uncollected result back); `onClaimed` hands the new balance
 * to the page, which counts the header balance up to it.
 */

const BOX_COUNT = 8;
const SHAKE_MS = 750;
const REVEAL_OTHERS_DELAY_MS = 900;
const REVEAL_OTHERS_STEP_MS = 170;

/** Box colours (c1 → c2 gradient, glow), one per box. */
const BOX_THEMES: { c1: string; c2: string; glow: string }[] = [
  { c1: "#ff4d8d", c2: "#b3125a", glow: "rgba(255,77,141,0.85)" },
  { c1: "#3ddcff", c2: "#1265c2", glow: "rgba(61,220,255,0.85)" },
  { c1: "#b46bff", c2: "#5b1bb3", glow: "rgba(180,107,255,0.85)" },
  { c1: "#4dff9a", c2: "#0f8a4c", glow: "rgba(77,255,154,0.85)" },
  { c1: "#ffa24d", c2: "#c24c12", glow: "rgba(255,162,77,0.85)" },
  { c1: "#ff5c5c", c2: "#a3121e", glow: "rgba(255,92,92,0.85)" },
  { c1: "#5c8bff", c2: "#2a2fb3", glow: "rgba(92,139,255,0.85)" },
  { c1: "#ffe14d", c2: "#c28a12", glow: "rgba(255,225,77,0.85)" },
];

const CONFETTI_COLORS = ["#fde047", "#f472b6", "#67e8f9", "#a78bfa", "#4ade80", "#fb923c", "#ffffff"];

type Phase = "loading" | "pick" | "busy" | "done" | "collecting" | "cooldown" | "error";

interface Revealed {
  kind: DailyBonusKind;
  amount: number;
  /** Opened by the player (vs. shown when the round ended). */
  picked: boolean;
}

const money = (n: number) => `$${n.toFixed(2)}`;

function safely(play: () => void) {
  try {
    play();
  } catch {
    /* sound is decoration only */
  }
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")).join(":");
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: Math.random() * 100,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        x: `${(Math.random() - 0.5) * 30}cqw`,
        r: `${Math.round((Math.random() - 0.5) * 1440)}deg`,
        dur: `${2.2 + Math.random() * 1.8}s`,
        d: `${Math.random() * 0.6}s`,
      })),
    []
  );
  return (
    <div className="db-confetti" aria-hidden>
      {pieces.map((p, i) => (
        <i
          key={i}
          style={
            {
              left: `${p.left}%`,
              background: p.color,
              "--x": p.x,
              "--r": p.r,
              "--dur": p.dur,
              "--d": p.d,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

function BoxContents({ box, others }: { box: Revealed; others: boolean }) {
  return (
    <span className={`db-reveal ${others ? "is-others" : ""}`}>
      {box.kind === "prize" && (
        <>
          <span className="db-coin">$</span>
          <span className="db-amount">{money(box.amount)}</span>
        </>
      )}
      {box.kind === "empty" && (
        <>
          <span className="db-label is-empty">EMPTY</span>
        </>
      )}
      {box.kind === "retry" && (
        <>
          <span className="db-retry-icon">↻</span>
          <span className="db-label is-retry">TRY AGAIN</span>
        </>
      )}
    </span>
  );
}

export function DailyBonusModal({
  onClose,
  onClaimed,
}: {
  onClose: () => void;
  /** The round ended: the new balance and the prize (0 for an empty box). */
  onClaimed: (balance: number, amount: number) => void;
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [revealed, setRevealed] = useState<(Revealed | null)[]>(() => Array(BOX_COUNT).fill(null));
  const [shaking, setShaking] = useState<number | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: "" | "is-retry" | "is-win" | "is-empty" }>({
    text: "Pick a mystery box!",
    tone: "",
  });
  const [result, setResult] = useState<{ kind: DailyBonusKind; amount: number } | null>(null);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [showConfetti, setShowConfetti] = useState(false);
  const timers = useRef<number[]>([]);

  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  /** Shows a finished round that's waiting for COLLECT (e.g. after a page refresh). */
  const showPending = useCallback((p: DailyBonusPending) => {
    setRevealed(p.board.map((b, i) => ({ kind: b.kind, amount: b.amount, picked: i === p.index })));
    setResult({ kind: p.kind, amount: p.amount });
    setMessage(
      p.kind === "prize"
        ? { text: `You won ${money(p.amount)}!`, tone: "is-win" }
        : { text: "Empty box… better luck tomorrow!", tone: "is-empty" }
    );
    setPhase("done");
  }, []);

  // Load today's round (and any "try again" boxes already opened in it).
  useEffect(() => {
    let cancelled = false;
    getDailyBonusRequest()
      .then((status) => {
        if (cancelled) return;
        if (status.pending) {
          showPending(status.pending);
          return;
        }
        if (!status.available) {
          setNextAt(status.nextAvailableAt ? Date.parse(status.nextAvailableAt) : null);
          setMessage({ text: "You've already opened today's bonus", tone: "" });
          setPhase("cooldown");
          return;
        }
        if (status.opened.length) {
          setRevealed((prev) => {
            const next = [...prev];
            status.opened.forEach((o) => (next[o.index] = { kind: o.kind, amount: o.amount, picked: true }));
            return next;
          });
          setMessage({ text: "Try again! Pick another box", tone: "is-retry" });
        }
        setPhase("pick");
      })
      .catch(() => {
        if (cancelled) return;
        setMessage({ text: "Couldn't load the bonus. Please try again later.", tone: "is-empty" });
        setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [showPending]);

  // Countdown tick while waiting for tomorrow's round.
  useEffect(() => {
    if (phase !== "cooldown") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  /** COLLECT / CLOSE at the end of a round: only now is the prize paid into the balance; the popup
   * stays open until the server confirms it. */
  const collect = useCallback(async () => {
    if (phase !== "done") return;
    setPhase("collecting");
    try {
      const paid = await collectDailyBonusRequest();
      if (paid.amount > 0) safely(playCoinDing);
      onClaimed(paid.balance, paid.amount);
      onClose();
    } catch (err) {
      // Already collected (e.g. in another tab): nothing left to wait for.
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        onClose();
        return;
      }
      setMessage({ text: "Couldn't collect — tap again", tone: "is-empty" });
      setPhase("done");
    }
  }, [phase, onClaimed, onClose]);

  const pick = useCallback(
    async (index: number) => {
      if (phase !== "pick" || revealed[index]) return;
      safely(resumeAudio);
      setPhase("busy");
      setShaking(index);
      safely(playShakeRattle);
      const started = Date.now();

      let answer;
      try {
        answer = await pickDailyBonusBoxRequest(index);
      } catch (err) {
        setShaking(null);
        const data = axios.isAxiosError(err)
          ? (err.response?.data as { nextAvailableAt?: string; pending?: DailyBonusPending } | undefined)
          : undefined;
        const nextIso = data?.nextAvailableAt;
        if (data?.pending) {
          showPending(data.pending);
        } else if (nextIso) {
          setNextAt(Date.parse(nextIso));
          setMessage({ text: "You've already opened today's bonus", tone: "" });
          setPhase("cooldown");
        } else {
          setMessage({ text: "Something went wrong — pick again", tone: "is-empty" });
          setPhase("pick");
        }
        return;
      }

      const wait = Math.max(0, SHAKE_MS - (Date.now() - started));
      later(() => {
        setShaking(null);
        setRevealed((prev) => {
          const next = [...prev];
          next[index] = { kind: answer.kind, amount: answer.amount, picked: true };
          return next;
        });

        if (!answer.done) {
          safely(playBurst);
          setMessage({ text: "Try again! Pick another box", tone: "is-retry" });
          setPhase("pick");
          return;
        }

        if (answer.kind === "prize") {
          safely(playWinChime);
          setMessage({ text: `You won ${money(answer.amount)}!`, tone: "is-win" });
          setShowConfetti(true);
        } else {
          safely(playBurst);
          setMessage({ text: "Empty box… better luck tomorrow!", tone: "is-empty" });
        }
        setResult({ kind: answer.kind, amount: answer.amount });

        // Then show what was in every other box, one after another.
        const board = answer.board ?? [];
        let step = 0;
        board.forEach((box, i) => {
          if (i === index) return;
          const delay = REVEAL_OTHERS_DELAY_MS + step++ * REVEAL_OTHERS_STEP_MS;
          later(() => {
            setRevealed((prev) => {
              if (prev[i]) return prev;
              const next = [...prev];
              next[i] = { kind: box.kind, amount: box.amount, picked: false };
              return next;
            });
            if (box.kind === "prize") safely(playCoinDing);
          }, delay);
        });
        later(() => setPhase("done"), REVEAL_OTHERS_DELAY_MS + step * REVEAL_OTHERS_STEP_MS + 200);
      }, wait);
    },
    [phase, revealed, later, showPending]
  );

  const roundOver = phase === "done" || phase === "collecting" || (phase === "busy" && result !== null);
  const collecting = phase === "collecting";
  const locked = phase === "cooldown";

  // ✕ or a click outside the panel closes the popup at any time (except while COLLECT is being
  // saved). Nothing is lost: the server keeps today's round, and a won-but-not-collected prize comes
  // back the next time the popup opens.
  const canClose = !collecting;

  return (
    <div
      className="db-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Daily bonus"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && canClose) onClose();
      }}
    >
      <div className="db-panel">
        <div className="db-rays" />
        <div className="db-bulbs" />
        {showConfetti && <Confetti />}

        {canClose && (
          <button type="button" className="db-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        )}

        <div className="db-title">DAILY BONUS</div>
        <div className={`db-subtitle ${message.tone}`}>
          <span key={message.text} className="db-subtitle-anim">
            {phase === "loading" ? "Loading…" : message.text}
          </span>
        </div>

        <div className="db-grid">
          {Array.from({ length: BOX_COUNT }, (_, i) => {
            const box = revealed[i];
            const theme = BOX_THEMES[i];
            const others = Boolean(box && !box.picked);
            return (
              <button
                key={i}
                type="button"
                disabled={phase !== "pick" || Boolean(box)}
                onClick={() => pick(i)}
                aria-label={box ? `Box ${i + 1}: ${box.kind}` : `Open box ${i + 1}`}
                className={`db-box ${box ? "is-opened" : ""} ${others ? "is-others" : ""} ${shaking === i ? "is-shaking" : ""} ${locked ? "is-locked" : ""}`}
                style={
                  {
                    "--c1": theme.c1,
                    "--c2": theme.c2,
                    "--glow": theme.glow,
                    "--delay": `${(i % 4) * 0.25 + Math.floor(i / 4) * 0.4}s`,
                  } as CSSProperties
                }
              >
                <span className="db-gift">
                  <GiftBox c1={theme.c1} c2={theme.c2} opened={Boolean(box)} locked={locked} />
                  {!box && !locked && <span className="db-question">?</span>}
                </span>
                {locked && (
                  <span className="db-lock">
                    <LockBadge />
                  </span>
                )}
                {box && <BoxContents box={box} others={others} />}
                {box?.picked && roundOver && box.kind !== "retry" && <span className="db-picked-ring" />}
              </button>
            );
          })}
        </div>

        <div className="db-footer">
          {(phase === "done" || collecting) && result?.kind === "prize" && (
            <button type="button" className="db-button" onClick={collect} disabled={collecting}>
              {collecting ? "COLLECTING…" : `COLLECT ${money(result.amount)}`}
            </button>
          )}
          {(phase === "done" || collecting) && result && result.kind !== "prize" && (
            <button type="button" className="db-button is-plain" onClick={collect} disabled={collecting}>
              CLOSE
            </button>
          )}
          {locked && (
            <div className="db-countdown">
              Next bonus in
              <strong>{nextAt ? formatCountdown(nextAt - now) : "--:--:--"}</strong>
            </div>
          )}
          {phase === "error" && (
            <button type="button" className="db-button is-plain" onClick={onClose}>
              CLOSE
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
