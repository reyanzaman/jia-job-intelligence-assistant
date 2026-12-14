"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { getTrace } from "@/lib/api";
import { sheet } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Trace, TraceStep } from "@/lib/types";
import { Button } from "./Button";
import { Icon } from "./Icon";

const ICON: Record<string, string> = {
  read_cv: "file", experience: "file", review_repo: "github", portfolio: "github", match: "filter", analyse: "filter",
  search: "globe", find_internships: "globe", live_refresh: "globe", profile: "check", plan: "arrow", unlock: "up",
  build_cv: "file", application_pack: "mail", course: "play", mock_interview: "mic", interview_turn: "mic", ai: "sparkle", error: "alert",
};

const dur = (ms: number | null) => (ms === null ? "" : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`);
const clock = (at: number) => new Date(at * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** A small pulse-line glyph for the header button. */
const Pulse = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 12h4l3-8 4 16 3-8h4" />
  </svg>
);

function Row({ s, last }: { s: TraceStep; last: boolean }) {
  const reduce = useReducedMotion();
  return (
    <motion.li className={`ap-item ${s.kind} ${s.status}`} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <span className="ap-ic" aria-hidden>{s.status === "running" ? <span className="spin" /> : <Icon name={s.status === "error" ? "alert" : ICON[s.tool] ?? "check"} size={16} />}</span>
      <div className="ap-body">
        <span className="ap-title">{s.label}</span>
        {s.summary && <span className="ap-sum">{s.summary}</span>}
        <span className="ap-meta">
          <span className={`ap-badge ${s.kind}`}>{s.kind === "ai" ? <><Icon name="sparkle" size={11} />AI{s.ai_calls > 1 ? ` ×${s.ai_calls}` : ""}</> : "Code"}</span>
          {s.status === "running" ? <span className="ap-dur live">running{s.ms !== null ? ` · ${dur(s.ms)}` : ""}</span> : s.ms !== null && <span className="ap-dur">{dur(s.ms)}</span>}
          {s.status === "error" && <span className="ap-badge err">Failed</span>}
          {s.status === "blocked" && <span className="ap-badge err">Blocked</span>}
          <span className="ap-time">{clock(s.at)}</span>
        </span>
      </div>
      {last && <span className="sr-only">Latest step</span>}
    </motion.li>
  );
}

/** "Activity" button for the header, and the slide-in "What Jia did" panel it opens. */
export function ActivityButton() {
  const { state } = useJia();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [t, setT] = useState<Trace | null>(null);
  const [err, setErr] = useState("");
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => { setOpen(false); btn.current?.focus(); }, []);

  const load = useCallback(async () => {
    try { setT(await getTrace()); setErr(""); } catch { setErr("Couldn't load the activity log. It refreshes on its own."); }
  }, []);
  const busy = !!state?.busy || !!t?.busy;
  const tick = `${state?.stage}|${state?.steps?.length}|${state?.spend_usd}|${Object.keys(state?.applications ?? {}).length}`;
  useEffect(() => { if (open) void load(); }, [open, tick, load]);
  useEffect(() => {
    if (!open || !busy) return;
    const iv = setInterval(() => void load(), 1500);
    return () => clearInterval(iv);
  }, [open, busy, load]);

  // Keep the newest step in view while Jia works (only if the reader is already near the bottom).
  const n = t?.steps.length ?? 0;
  useEffect(() => {
    const el = list.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [n, reduce]);

  // Focus trap and Escape, like Sheet.
  useEffect(() => {
    if (!open) return;
    const f = setTimeout(() => panel.current?.querySelector<HTMLElement>("button")?.focus(), 50);
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab" || !panel.current) return;
      const els = [...panel.current.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])")].filter((x) => !x.hasAttribute("disabled"));
      if (!els.length) return;
      const [first, last] = [els[0], els[els.length - 1]];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (!panel.current.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
    };
    addEventListener("keydown", k);
    return () => { clearTimeout(f); removeEventListener("keydown", k); };
  }, [open, close]);

  const steps = t?.steps ?? [];
  const total = t ? `${t.count} step${t.count === 1 ? "" : "s"} · ${t.ai_calls} AI call${t.ai_calls === 1 ? "" : "s"} · $${t.spend_usd.toFixed(3)}` : "Loading…";
  return (
    <>
      <Button ref={btn} size="sm" variant="ghost" className="act-btn" onClick={() => setOpen(true)} disabled={!state}
        aria-haspopup="dialog" aria-expanded={open} aria-label="Activity: what Jia did" title="What Jia did: every step, timed">
        <Pulse />{busy && <span className="act-live" aria-hidden />}<span className="hide-sm">Activity</span>
      </Button>
      <AnimatePresence>
        {open && (
          <>
            <motion.div key="scrim" className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
            <motion.div key="ap" ref={panel} className="ap" role="dialog" aria-modal="true" aria-labelledby={id}
              initial={reduce ? { opacity: 0 } : { x: "100%" }} animate={reduce ? { opacity: 1 } : { x: 0 }} exit={reduce ? { opacity: 0 } : { x: "100%" }}
              transition={reduce ? { duration: 0.2 } : sheet}>
              <div className="ap-head">
                <div style={{ minWidth: 0 }}>
                  <h2 id={id} className="h3">What Jia did</h2>
                  <p className="ap-total num" aria-live="polite">{total}</p>
                </div>
                <Button size="sm" variant="ghost" icon onClick={close} aria-label="Close the activity log"><Icon name="x" size={18} /></Button>
              </div>
              <p className="ap-legend tiny">
                <span className="ap-badge code">Code</span> computes the facts: matching, scores, chances, the Unlock counts.{" "}
                <span className="ap-badge ai"><Icon name="sparkle" size={11} />AI</span> writes the words{t?.model ? ` (${t.model})` : ""}.
              </p>
              {err && <p className="small ap-err" role="alert"><Icon name="alert" size={14} /> {err}</p>}
              <ol ref={list} className="ap-list" tabIndex={0} aria-label="Steps, oldest first">
                {steps.map((s, i) => <Row key={`${s.at}-${i}`} s={s} last={i === steps.length - 1} />)}
                {t && !steps.length && <li className="ap-empty small">Nothing yet. Steps appear here as Jia reads your brief, searches and scores.</li>}
              </ol>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
