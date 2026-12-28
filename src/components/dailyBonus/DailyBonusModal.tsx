import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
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
/** The 8 jewel boxes, in order: red, cyan, purple, green / orange, pink, blue, gold. */
const BOX_THEMES: { c1: string; c2: string; glow: string }[] = [
  { c1: "#ff3348", c2: "#9e0618", glow: "rgba(255,51,72,0.85)" },
  { c1: "#35dcff", c2: "#0a78b8", glow: "rgba(53,220,255,0.85)" },
  { c1: "#c157ff", c2: "#6312b0", glow: "rgba(193,87,255,0.85)" },
  { c1: "#36e86a", c2: "#08802f", glow: "rgba(54,232,106,0.85)" },
  { c1: "#ffa22e", c2: "#c25008", glow: "rgba(255,162,46,0.85)" },
  { c1: "#ff48c0", c2: "#ab0f74", glow: "rgba(255,72,192,0.85)" },
  { c1: "#3a67ff", c2: "#1422b0", glow: "rgba(58,103,255,0.85)" },
  { c1: "#ffd83a", c2: "#c08a0a", glow: "rgba(255,216,58,0.85)" },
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

/** "How it works" strip shown while the player is choosing: tap a box → see the prize → collect. */
function HowItWorks() {
  const steps: { n: number; text: string; icon: ReactNode }[] = [
    {
      n: 1,
      text: "Tap any box",
      // a pointing hand tapping
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden>
          <circle cx="11" cy="5" r="3.2" fill="none" stroke="#7cc4ff" strokeWidth="1.4" opacity="0.8" />
          <path
            d="M9.6 12.2V5.4a1.4 1.4 0 0 1 2.8 0v5.2l.5-.1a1.4 1.4 0 0 1 1.6 1l.1.3.5-.1a1.4 1.4 0 0 1 1.6 1l.1.4.4-.1a1.4 1.4 0 0 1 1.7 1.2l.2 2.3c.2 2.6-1.6 5-4.2 5.4l-1.1.2a4.6 4.6 0 0 1-4.4-1.8l-3-4.1a1.3 1.3 0 0 1 2-1.6z"
            fill="#ffe7a3"
            stroke="#7a4600"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
        </svg>
      ),
    },
    {
      n: 2,
      text: "See your prize",
      // an open chest with a coin popping out
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M4 13h16v7H4z" fill="#c157ff" stroke="#f2c14e" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M3 10.5 6 6h12l3 4.5z" fill="#8a2be2" stroke="#f2c14e" strokeWidth="1.2" strokeLinejoin="round" transform="rotate(-14 4 10)" />
          <rect x="11" y="13" width="2" height="7" fill="#f2c14e" />
          <circle cx="15.5" cy="6" r="3.2" fill="#ffd34d" stroke="#a8650a" strokeWidth="0.8" />
          <text x="15.5" y="7.6" textAnchor="middle" fontSize="4.4" fontWeight="900" fill="#7a4300">$</text>
        </svg>
      ),
    },
    {
      n: 3,
      text: "Tap COLLECT",
      // coins going into the balance
      icon: (
        <svg viewBox="0 0 24 24" aria-hidden>
          <ellipse cx="12" cy="18" rx="7" ry="2.6" fill="#c98a1c" />
          <ellipse cx="12" cy="16.6" rx="7" ry="2.6" fill="#ffd34d" stroke="#a8650a" strokeWidth="0.7" />
          <ellipse cx="12" cy="13.4" rx="7" ry="2.6" fill="#c98a1c" />
          <ellipse cx="12" cy="12" rx="7" ry="2.6" fill="#ffe27a" stroke="#a8650a" strokeWidth="0.7" />
          <path d="M12 2v6m-2.6-2.6L12 8l2.6-2.6" fill="none" stroke="#4ade80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ),
    },
  ];
  return (
    <ol className="db-howto" aria-label="How the daily bonus works">
      {steps.map((s, i) => (
        <li key={s.n} className="db-howto-step">
          <span className="db-howto-icon">{s.icon}</span>
          <span className="db-howto-text">
            <b>{s.n}</b> {s.text}
          </span>
          {i < steps.length - 1 && <span className="db-howto-arrow" aria-hidden>›</span>}
        </li>
      ))}
    </ol>
  );
}

const DEFAULT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** Hours, minutes and seconds left, each two digits ("05", "12", "44"). */
function countdownParts(ms: number): [string, string, string] {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((v) => String(v).padStart(2, "0")) as [string, string, string];
}

/** When the next bonus unlocks, in the player's own time: "today at 9:42 PM", "tomorrow at 9:42 PM"
 * (or the weekday for anything further off). */
function unlockTimeText(at: number, now: number): string {
  const when = new Date(at);
  const time = when.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayStart(when) - dayStart(new Date(now))) / 86_400_000);
  if (days <= 0) return `today at ${time}`;
  if (days === 1) return `tomorrow at ${time}`;
  return `${when.toLocaleDateString([], { weekday: "long" })} at ${time}`;
}

/** Today's bonus is already collected: when the next one unlocks, and how far through the wait the
 * player is (a gold bar that fills up). Sits where "How it works" sits while choosing. */
function CooldownInfo({ nextAt, now, cooldownMs }: { nextAt: number | null; now: number; cooldownMs: number }) {
  const left = nextAt ? Math.max(0, nextAt - now) : cooldownMs;
  const progress = Math.min(Math.max(1 - left / cooldownMs, 0), 1);
  return (
    <div className="db-wait" role="status">
      <div className="db-wait-line">
        {/* a small clock */}
        <svg className="db-wait-clock" viewBox="0 0 24 24" aria-hidden>
          <circle cx="12" cy="12" r="9.2" fill="#0c1a45" stroke="#e2ad3c" strokeWidth="2" />
          <path d="M12 6.8V12l3.6 2.2" fill="none" stroke="#fde047" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>
          Your next bonus unlocks <b>{nextAt ? unlockTimeText(nextAt, now) : "soon"}</b>
        </span>
      </div>
      <div
        className="db-wait-bar"
        role="progressbar"
        aria-label="Time until your next bonus"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
      >
        <span style={{ width: `${progress * 100}%` }} />
      </div>
    </div>
  );
}

/** The big HH : MM : SS countdown to the next bonus, each part in its own labelled tile. */
function CountdownTiles({ ms }: { ms: number }) {
  const [h, m, s] = countdownParts(ms);
  const tiles: [string, string][] = [
    [h, "HOURS"],
    [m, "MINUTES"],
    [s, "SECONDS"],
  ];
  return (
    <div className="db-tiles" aria-label={`Next bonus in ${Number(h)} hours ${Number(m)} minutes ${Number(s)} seconds`}>
      {tiles.map(([value, label], i) => (
        <div key={label} className="db-tile-wrap">
          <div className="db-tile">
            <span className="db-tile-value">{value}</span>
            <span className="db-tile-label">{label}</span>
          </div>
          {i < tiles.length - 1 && <span className="db-tile-colon" aria-hidden>:</span>}
        </div>
      ))}
    </div>
  );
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
          {/* two lines, sized to the box (DailyBonus.css .db-label.is-long) */}
          <span className="db-label is-retry is-long">
            Better Luck
            <br />
            Tomorrow!
          </span>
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
  const [message, setMessage] = useState<{ text: string; tone: "" | "is-retry" | "is-win" | "is-empty" | "is-done" }>({
    text: "Select any box to open it and claim your daily bonus!",
    tone: "",
  });
  const [result, setResult] = useState<{ kind: DailyBonusKind; amount: number } | null>(null);
  const [nextAt, setNextAt] = useState<number | null>(null);
  const [cooldownMs, setCooldownMs] = useState(DEFAULT_COOLDOWN_MS);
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

  /** Today's bonus is already collected: say so, and count down to the next one. */
  const showCooldown = useCallback((nextIso: string | null | undefined) => {
    setNextAt(nextIso ? Date.parse(nextIso) : null);
    setNow(Date.now());
    setMessage({ text: "Today's bonus has been collected", tone: "is-done" });
    setPhase("cooldown");
  }, []);

  // Load today's round (and any "try again" boxes already opened in it). Run again when the wait for
  // the next bonus runs out while the popup is open.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const load = useCallback(() => {
    getDailyBonusRequest()
      .then((status) => {
        if (!aliveRef.current) return;
        if (status.cooldownMs > 0) setCooldownMs(status.cooldownMs);
        if (status.pending) {
          showPending(status.pending);
          return;
        }
        if (!status.available) {
          showCooldown(status.nextAvailableAt);
          return;
        }
        setRevealed(() => {
          const next: (Revealed | null)[] = Array(BOX_COUNT).fill(null);
          status.opened.forEach((o) => (next[o.index] = { kind: o.kind, amount: o.amount, picked: true }));
          return next;
        });
        setMessage(
          status.opened.length
            ? { text: "Try again! Pick another box", tone: "is-retry" }
            : { text: "Select any box to open it and claim your daily bonus!", tone: "" }
        );
        setPhase("pick");
      })
      .catch(() => {
        if (!aliveRef.current) return;
        setMessage({ text: "Couldn't load the bonus. Please try again later.", tone: "is-empty" });
        setPhase("error");
      });
  }, [showPending, showCooldown]);
  useEffect(load, [load]);

  // Countdown tick while waiting for the next round; when it runs out, the boxes unlock right here.
  useEffect(() => {
    if (phase !== "cooldown") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [phase]);
  const lastReloadRef = useRef(0);
  useEffect(() => {
    if (phase !== "cooldown" || nextAt === null || now < nextAt) return;
    // at most every 5s: if this device's clock runs ahead of the server's, the server may still say
    // "not yet" for a moment
    if (now - lastReloadRef.current < 5000) return;
    lastReloadRef.current = now;
    load();
  }, [phase, nextAt, now, load]);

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
          showCooldown(nextIso);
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
    [phase, revealed, later, showPending, showCooldown]
  );

  const roundOver = phase === "done" || phase === "collecting" || (phase === "busy" && result !== null);
  const collecting = phase === "collecting";
  const locked = phase === "cooldown";
  /** The box the player chose, while it opens and once the round is over: only it keeps animating
   * (with a light yellow glow); every other box stands still and looks disabled. None while the
   * player is choosing — also after a "try again" box, when every closed box can be picked again. */
  const selectedIndex = shaking ?? (roundOver ? revealed.findIndex((b) => b?.picked && b.kind !== "retry") : -1);
  const hasSelection = selectedIndex !== null && selectedIndex >= 0;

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
      {/* a plain solid navy panel in one gold border — no background picture */}
      <div className="db-panel">
        {showConfetti && <Confetti />}

        {canClose && (
          <button type="button" className="db-close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M6.5 6.5 L17.5 17.5 M17.5 6.5 L6.5 17.5" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" />
            </svg>
          </button>
        )}

        <div className="db-title-row">
          <div className="db-title">DAILY BONUS</div>
        </div>
        {/* the message sits in a gold-edged navy banner with pointed ends */}
        <div className="db-banner-wrap">
          <div className={`db-subtitle ${message.tone}`}>
            <span key={message.text} className="db-subtitle-anim">
              {message.tone === "is-done" && phase !== "loading" && (
                <svg className="db-done-check" viewBox="0 0 24 24" aria-hidden>
                  <circle cx="12" cy="12" r="11" fill="#16a34a" stroke="#bbf7d0" strokeWidth="1.5" />
                  <path d="M6.8 12.4l3.4 3.4 7-7.4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
              {phase === "loading" ? "Loading…" : message.text}
            </span>
          </div>
        </div>
        {/* while choosing: tap a box → see your prize → press COLLECT */}
        {phase === "pick" && <HowItWorks />}
        {/* already collected today: when the next one unlocks, and a bar filling up towards it */}
        {locked && <CooldownInfo nextAt={nextAt} now={now} cooldownMs={cooldownMs} />}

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
                className={`db-box ${box ? "is-opened" : ""} ${others ? "is-others" : ""} ${shaking === i ? "is-shaking" : ""} ${locked ? "is-locked" : ""} ${
                  hasSelection ? (i === selectedIndex ? "is-selected" : "is-dimmed") : ""
                }`}
                style={
                  {
                    "--c1": theme.c1,
                    "--c2": theme.c2,
                    "--glow": theme.glow,
                    "--delay": `${(i % 4) * 0.25 + Math.floor(i / 4) * 0.4}s`,
                  } as CSSProperties
                }
              >
                {hasSelection && i === selectedIndex && <span className="db-select-glow" aria-hidden />}
                <span className="db-gift">
                  {/* the "?" badge is drawn inside the box (GiftBox) */}
                  <GiftBox c1={theme.c1} c2={theme.c2} opened={Boolean(box)} locked={locked} />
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
            <div className="db-wait-footer">
              <div className="db-countdown">
                <span className="db-countdown-title">NEXT BONUS IN</span>
                <CountdownTiles ms={nextAt ? nextAt - now : 0} />
              </div>
              <button type="button" className="db-button is-plain" onClick={onClose}>
                GOT IT
              </button>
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
