import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { getToken, resolveApiBaseUrl } from "./client";
import { watchLiveSocket } from "./connectionWatch";

/**
 * The page's one live connection to the server (backEnd realtime/playerSocket.ts). It replaces the
 * old repeated checks and separate live streams: the server pushes the balance, jackpot, lobby,
 * maintenance / inspect-lock switches, announcements and "logged in elsewhere" when they change.
 * Spins don't use it — they stay normal requests, so money never depends on this connection.
 *
 * Disconnected: socket.io reconnects by itself (1 s, then up to every 5 s, forever) and falls back
 * to plain HTTP requests where a network blocks WebSockets. After every reconnect the page sends
 * again what it registered (the game it's in, the jackpot it watches) and catches up
 * (onLiveConnect), so nothing missed during the break stays wrong on screen.
 */

const SOCKET_PATH = "/api/socket.io";

let socket: Socket | null = null;
/** The login the socket last connected with. */
let usedToken: string | null = null;
/** Sent on every (re)connect — the game the player is in, the jackpot a game watches. */
const registrations = new Map<string, (s: Socket) => void>();
/** The last value of state-like events, for parts of the page that open after it arrived. */
const lastValues = new Map<string, unknown>();
const STATE_EVENTS = ["site", "lobby"];

function liveSocket(): Socket {
  if (socket) return socket;
  const s = io(resolveApiBaseUrl(), {
    path: SOCKET_PATH,
    // the login at the moment of each (re)connect — a new login reconnects (restartLiveSocket)
    auth: (cb) => {
      usedToken = getToken() ?? "";
      cb({ token: usedToken });
    },
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 5_000,
  });
  s.on("connect", () => {
    s.emit("visible", document.visibilityState === "visible");
    for (const send of registrations.values()) send(s);
  });
  for (const event of STATE_EVENTS) s.on(event, (value: unknown) => lastValues.set(event, value));
  document.addEventListener("visibilitychange", () => {
    if (s.connected) s.emit("visible", document.visibilityState === "visible");
  });
  // down too long while the page is open: the "Internet connection issue" card (api/connectionWatch.ts)
  watchLiveSocket(s);
  socket = s;
  return s;
}

/** Login changed (logged in, out, or as someone else): reconnect so the server knows who this is. */
export function restartLiveSocket(): void {
  if (!socket) return void liveSocket();
  if (usedToken === (getToken() ?? "")) return;
  socket.disconnect();
  socket.connect();
}

/** Listens to one server event; returns the "stop listening" function. */
export function onLive<T = unknown>(event: string, fn: (data: T) => void): () => void {
  const s = liveSocket();
  s.on(event, fn);
  return () => void s.off(event, fn);
}

/** The live connection is up right now. */
export function liveConnected(): boolean {
  return liveSocket().connected;
}

/** Runs `fn` on every (re)connect — to catch up on what changed while the connection was down. */
export function onLiveConnect(fn: () => void): () => void {
  const s = liveSocket();
  s.on("connect", fn);
  return () => void s.off("connect", fn);
}

/**
 * Tells the server something that must hold for as long as it's registered (e.g. "in this game"):
 * sent now, and again after every reconnect. `stop` runs when unregistering (if connected).
 */
export function liveRegister(key: string, send: (s: Socket) => void, stop?: (s: Socket) => void): () => void {
  const s = liveSocket();
  registrations.set(key, send);
  if (s.connected) send(s);
  return () => {
    if (registrations.get(key) !== send) return;
    registrations.delete(key);
    if (stop && s.connected) stop(s);
  };
}

/** The site switches the server pushes ("site"). */
export interface SiteSwitches {
  inspectLock: boolean;
  maintenance: boolean;
  maintenanceMessage: string;
}

/** The site switches already received, if any (so a part opening later needn't ask the server). */
export function liveSiteSwitches(): SiteSwitches | undefined {
  return lastValues.get("site") as SiteSwitches | undefined;
}

/** The latest value of a state-like event ("site", "lobby"), live; undefined until it first arrives. */
export function useLiveState<T>(event: string): T | undefined {
  const [value, setValue] = useState<T | undefined>(() => lastValues.get(event) as T | undefined);
  useEffect(() => {
    const now = lastValues.get(event) as T | undefined;
    if (now !== undefined) setValue(now);
    return onLive<T>(event, setValue);
  }, [event]);
  return value;
}

/** Calls the latest `fn` whenever the server sends `event` (while the component is mounted). */
export function useLiveEvent<T = unknown>(event: string, fn: (data: T) => void, enabled = true): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!enabled) return;
    return onLive<T>(event, (data) => ref.current(data));
  }, [event, enabled]);
}
