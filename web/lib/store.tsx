"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError, asState, clearTabStorage, NotReadyError, savedSessions, SessionExpiredError, sid } from "./api";
import type { JiaState, Stage } from "./types";

export type Mood = "idle" | "thinking" | "listening" | "speaking";

/** Any failure -> one short, actionable sentence (never a stack trace). 400s already carry the server's friendly text. */
export function friendly(e: unknown): string {
  if (e instanceof ApiError) {
    const m = e.message || "";
    if (e.status === 401) return "JIA needs the demo passcode. Enter it to continue.";
    if (e.status === 402) return /session/i.test(m) ? "This session hit its AI spending limit. Press Start over in the header to begin a new session."
      : "The demo's overall AI budget is used up, so AI features are paused.";
    if (e.status === 503 || e.status === 504 || e.status === 429) return "The AI is busy right now. Wait a few seconds and retry.";
    if (e.status === 502) return m && !/bad gateway/i.test(m) ? m : "A service JIA relies on didn't answer. Please retry.";
    if (e.status >= 500) return m && !/internal server error/i.test(m) ? m : "Something went wrong on JIA's side. Please retry.";
    return m || "Please check the form and try again.";
  }
  if (e instanceof TypeError) return "Can't reach JIA's server. Check your connection, then retry.";
  return "Something unexpected happened. Please retry.";
}

interface Ctx {
  sid: string;
  state: JiaState | null;
  error: string;
  setError: (e: string) => void;
  /** Re-runs the action that last failed (shown as "Retry" on the toast). */
  retry: (() => void) | null;
  mood: Mood;
  setMood: (m: Mood) => void;
  /** Run an action; if it returns state, render it. Errors become a toast; NotReady becomes a "coming online" flag. */
  act: <T>(fn: () => Promise<T>, opts?: ActOpts) => Promise<T | undefined>;
  refresh: () => Promise<void>;
  go: (s: Stage) => void;
  setState: (s: JiaState) => void;
  notReady: Set<string>;
  pending: boolean;
  /** Ask JIA's chat to do something (set by the chat panel). */
  ask: (text: string, opts?: { open?: boolean; voice?: boolean }) => void;
  setAsk: (fn: (text: string, opts?: { open?: boolean; voice?: boolean }) => void) => void;
  /** Start over: a brand-new session, an empty store and tab storage (passcode kept), back to the brief.
   *  The old session stays saved and can be opened again from Sessions. */
  startOver: () => Promise<boolean>;
  /** Switch to another saved session of this browser. */
  openSession: (id: string) => void;
}

/** quiet: don't animate JIA. onError: show the message inline instead of the toast (the caller keeps the user's input). */
export type ActOpts = { quiet?: boolean; onError?: (msg: string) => void };

const C = createContext<Ctx | null>(null);
export const useJia = () => {
  const c = useContext(C);
  if (!c) throw new Error("useJia outside JiaProvider");
  return c;
};

/** The key remounts the whole app on Start over, so no screen, chat or in-flight request keeps the old session's data. */
export function JiaProvider({ children }: { children: ReactNode }) {
  const [gen, setGen] = useState(0);
  const restart = useCallback(() => setGen((g) => g + 1), []);
  return <Inner key={gen} restart={restart}>{children}</Inner>;
}

function Inner({ children, restart }: { children: ReactNode; restart: () => void }) {
  const [id, setId] = useState("");
  const [state, setState] = useState<JiaState | null>(null);
  const [error, setErr] = useState("");
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const setError = useCallback((e: string) => { setErr(e); if (!e) setRetry(null); }, []);
  const [mood, setMood] = useState<Mood>("idle");
  const [pending, setPending] = useState(0);
  const [notReady, setNotReady] = useState<Set<string>>(new Set());
  const askRef = useRef<(t: string, o?: { open?: boolean; voice?: boolean }) => void>(() => {});

  const boot = useCallback(async () => {
    let s = sid.get() || savedSessions.list()[0] || "";  // a new tab picks up this browser's latest session
    try {
      if (!s) s = await api.newSession();
      sid.set(s);
      setId(s);
      setState(await api.state());
      savedSessions.add(s);
    } catch (e) {
      if (e instanceof SessionExpiredError) {
        savedSessions.remove(s);
        sid.clear();
        const n = await api.newSession();
        setId(n);
        setState(await api.state());
      } else { setError(friendly(e)); setTimeout(() => { if (!stateRef.current) void bootRef.current(); }, 5000); }  // keep trying until JIA answers
    }
  }, [setError]);
  const bootRef = useRef(boot);
  useEffect(() => { bootRef.current = boot; }, [boot]);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(() => { void boot(); }, [boot]);

  const refresh = useCallback(async () => {
    try { setState(await api.state()); }
    catch (e) { if (e instanceof SessionExpiredError) { sid.clear(); await boot(); } }
  }, [boot]);

  // Back online: pick up where JIA is (or start the session that couldn't start while offline).
  useEffect(() => {
    const back = () => { setError(""); void (sid.get() ? refresh() : boot()); };
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [boot, refresh, setError]);

  const act = useCallback(async <T,>(fn: () => Promise<T>, opts?: ActOpts): Promise<T | undefined> => {
    setPending((n) => n + 1);
    if (!opts?.quiet) setMood("thinking");
    setError("");
    try {
      const r = await fn();
      const s = asState(r);
      if (s) setState(s);
      return r;
    } catch (e) {
      if (e instanceof NotReadyError) setNotReady((p) => new Set(p).add(e.route));
      else if (e instanceof SessionExpiredError) { sid.clear(); await boot(); setError("Your session expired, so JIA started a fresh one."); }
      else {
        const msg = friendly(e);
        if (e instanceof Error) console.warn("[jia]", e);  // details for the console only, never the screen
        if (opts?.onError) opts.onError(msg);
        else { setErr(msg); setRetry(() => () => void actRef.current(fn, opts)); }
      }
      return undefined;
    } finally {
      setPending((n) => n - 1);
      if (!opts?.quiet) setMood("idle");
    }
  }, [boot, setError]);
  const actRef = useRef(act);
  useEffect(() => { actRef.current = act; }, [act]);

  // Poll while JIA works in the background (search, course, auto-fill).
  const live = !!state && (state.busy || state.course?.status === "running" || state.course?.status === "queued" ||
    Object.values(state.applications ?? {}).some((a) => a.status === "filling"));
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => void refresh(), 1000);
    return () => clearInterval(t);
  }, [live, refresh]);

  const go = useCallback((s: Stage) => {
    setState((p) => (p ? { ...p, stage: s } : p)); // optimistic, the server confirms
    void act(() => api.stage(s), { quiet: true });
  }, [act]);

  const startOver = useCallback(async () => {
    try {
      const fresh = await api.newSession();  // the passcode is checked here, before anything is cleared
      clearTabStorage();
      sid.set(fresh);
      restart();
      return true;
    } catch (e) {
      setErr(friendly(e));
      return false;
    }
  }, [restart]);

  const openSession = useCallback((to: string) => {
    clearTabStorage();
    sid.set(to);
    savedSessions.add(to);
    restart();
  }, [restart]);

  const value = useMemo<Ctx>(() => ({
    sid: id, state, error, setError, retry, mood: live && mood === "idle" ? "thinking" : mood, setMood, act, refresh, go, setState,
    notReady, pending: pending > 0,
    ask: (t, o) => askRef.current(t, o),
    setAsk: (fn) => { askRef.current = fn; },
    startOver,
    openSession,
  }), [id, state, error, setError, retry, mood, live, act, refresh, go, notReady, pending, startOver, openSession]);

  return <C.Provider value={value}>{children}</C.Provider>;
}
