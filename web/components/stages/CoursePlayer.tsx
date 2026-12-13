"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, asState } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { usePip } from "@/lib/store";
import type { CourseModule, CourseSlide, ModuleResult, Person } from "@/lib/types";
import { speak, stopSpeaking } from "@/lib/voice";
import { FitRing } from "../graphics/FitRing";
import { Button } from "../ui/Button";
import { useCycle, Working } from "../ui/Controls";
import { Icon } from "../ui/Icon";

/* ------------------------------------------------------------------ topic icons (simple line drawings) */
const GLYPH: Record<string, ReactNode> = {
  code: <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" /></>,
  data: <><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></>,
  cloud: <><path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6.2 9 4.5 4.5 0 0 0 7 18Z" /></>,
  design: <><circle cx="12" cy="12" r="8" /><circle cx="9" cy="10" r="1.2" /><circle cx="14.5" cy="9" r="1.2" /><path d="M12 20c-1.5-1.5-.5-3.5 1.5-3.5H16a4 4 0 0 0 4-4" /></>,
  people: <><circle cx="9" cy="8" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><circle cx="17" cy="9" r="2.4" /><path d="M16 14.2a4.5 4.5 0 0 1 5 4.8" /></>,
  chart: <><path d="M4 20V4M4 20h16" /><path d="m7 15 4-4 3 3 5-6" /></>,
  shield: <><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z" /><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5" /></>,
};
export function TopicIcon({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {GLYPH[name] ?? GLYPH.book}
    </svg>
  );
}

/* ------------------------------------------------------------------ tiny syntax highlighter (no dependency) */
const KW = new Set(("def return if elif else for while in is not and or import from as class const let var function new try except catch " +
  "finally with yield async await lambda pass break continue raise throw public private static void int str bool true false null none " +
  "export interface type extends implements this self select from where join left right inner outer on group by order having limit " +
  "insert into values update set delete create table view distinct case when then end union all count sum avg min max over partition").split(" "));
function highlight(line: string, lang: string): ReactNode[] {
  const l = lang.toLowerCase();
  const cm = /^(py|python|r|bash|sh|shell|yaml|yml|ruby|powershell)$/.test(l) ? "#.*" : /^(sql|postgres|mysql|bigquery)$/.test(l) ? "--.*" : "\\/\\/.*";
  const re = new RegExp(`(${cm})|("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`[^\`]*\`)|\\b(\\d+(?:\\.\\d+)?)\\b|\\b([A-Za-z_]\\w*)\\b(?=\\s*\\()|\\b([A-Za-z_]\\w*)\\b`, "g");
  const out: ReactNode[] = [];
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const cls = m[1] ? "tk-c" : m[2] ? "tk-s" : m[3] ? "tk-n" : m[4] ? (KW.has(m[4].toLowerCase()) ? "tk-k" : "tk-f") : KW.has(m[5].toLowerCase()) ? "tk-k" : "";
    out.push(cls ? <span key={m.index} className={cls}>{m[0]}</span> : m[0]);
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push(line.slice(last));
  return out;
}

/* ------------------------------------------------------------------ one slide, by kind */
function SlideBody({ s, m, reduce }: { s: CourseSlide; m: CourseModule; reduce: boolean }) {
  const t = (i: number) => (reduce ? { duration: 0 } : stagger(i + 1, 0.12));
  const pop = reduce ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };
  const cards = (s.points ?? []).filter((p): p is { h: string; d: string } => typeof p !== "string");
  switch (s.kind) {
    case "intro":
      return (
        <div className="cs-intro">
          <motion.div className="cs-hero" aria-hidden initial={reduce ? false : { scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring}>
            <TopicIcon name={m.icon} size={56} />
          </motion.div>
          <div className="stack" style={{ gap: 14 }}>
            <h3 className="cs-title">{s.title}</h3>
            {s.lead && <p className="cs-lead">{s.lead}</p>}
            <ul className="cs-chips">
              {(s.points ?? []).map((p, i) => (
                <motion.li key={i} {...pop} transition={t(i)}><Icon name="check" size={14} />{typeof p === "string" ? p : p.h}</motion.li>
              ))}
            </ul>
          </div>
        </div>
      );
    case "points":
      return (
        <div className="stack" style={{ gap: 18 }}>
          <h3 className="cs-title">{s.title}</h3>
          <ol className="cs-points">
            {cards.map((p, i) => (
              <motion.li key={i} {...pop} transition={t(i)}>
                <span className="cs-num" aria-hidden>{i + 1}</span>
                <div><b>{p.h}</b><span>{p.d}</span></div>
              </motion.li>
            ))}
          </ol>
        </div>
      );
    case "flow":
      return (
        <div className="stack" style={{ gap: 22 }}>
          <h3 className="cs-title">{s.title}</h3>
          <ol className="cs-flow" aria-label="Steps in order">
            {(s.steps ?? []).map((p, i) => (
              <Fragment key={i}>
                {i > 0 && (
                  <motion.li className="cs-arrow" aria-hidden initial={reduce ? false : { opacity: 0, scaleX: 0 }} animate={{ opacity: 1, scaleX: 1 }} transition={t(i * 2 - 1)}>
                    <svg viewBox="0 0 32 16" width="32" height="16"><path d="M2 8h26m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </motion.li>
                )}
                <motion.li className="cs-step" {...pop} transition={t(i * 2)}>
                  <span className="cs-num" aria-hidden>{i + 1}</span><b>{p.h}</b><span>{p.d}</span>
                </motion.li>
              </Fragment>
            ))}
          </ol>
        </div>
      );
    case "compare":
      return (
        <div className="stack" style={{ gap: 18 }}>
          <h3 className="cs-title">{s.title}</h3>
          <div className="cs-compare">
            {[s.left, s.right].map((side, k) => side && (
              <motion.div key={k} className={`cs-side ${k ? "good" : "weak"}`} initial={reduce ? false : { opacity: 0, x: k ? 16 : -16 }} animate={{ opacity: 1, x: 0 }} transition={t(k)}>
                <b className="cs-side-h">{side.label}</b>
                <ul>{side.items.map((x, i) => <li key={i}><Icon name={k ? "check" : "x"} size={14} />{x}</li>)}</ul>
              </motion.div>
            ))}
            <span className="cs-vs" aria-hidden>vs</span>
          </div>
        </div>
      );
    case "code": {
      const lines = (s.code ?? "").split("\n");
      const focus = new Set(s.focus ?? []);
      return (
        <div className="stack" style={{ gap: 14 }}>
          <h3 className="cs-title">{s.title}</h3>
          <figure className="cs-code" style={{ margin: 0 }}>
            <div className="cs-code-bar" aria-hidden><i /><i /><i /><span>{s.lang || "code"}</span></div>
            <pre aria-label={`${s.lang || "Code"} example`}><code>
              {lines.map((ln, i) => (
                <span key={i} className={`cs-ln${focus.has(i + 1) ? " on" : ""}`}><span className="cs-lno" aria-hidden>{i + 1}</span>{highlight(ln, s.lang ?? "")}</span>
              ))}
            </code></pre>
            {s.caption && <figcaption>{s.caption}</figcaption>}
          </figure>
        </div>
      );
    }
    default: // tip
      return (
        <div className="stack" style={{ gap: 18 }}>
          <span className="cs-kicker"><Icon name="chat" size={16} />Interview question</span>
          <motion.blockquote className="cs-quote" {...pop} transition={t(0)}>“{s.quote}”</motion.blockquote>
          <h3 className="h4">{s.title}</h3>
          <ol className="cs-tips">{(s.points ?? []).map((p, i) => <motion.li key={i} {...pop} transition={t(i + 1)}>{typeof p === "string" ? p : p.h}</motion.li>)}</ol>
        </div>
      );
  }
}

/* ------------------------------------------------------------------ a module's checkpoint, inline in the player */
function ModuleCheck({ m, index, score, onDone, onNext }: { m: CourseModule; index: number; score?: number;
  onDone: (before: number) => void; onNext: () => void }) {
  const { act, state, refresh } = usePip();
  const [ans, setAns] = useState<Record<number, number>>({});
  const [res, setRes] = useState<ModuleResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const grading = useCycle(["Checking your answers…", "Updating your chances…"], busy, 1600);
  const all = m.quiz.every((_, i) => ans[i] != null);
  const submit = async () => {
    const before = state?.analysis?.summary.avg_now ?? 0;
    setBusy(true); setErr("");
    const r = await act(() => api.moduleCheckpoint(index, m.quiz.map((q, i) => ({ q: q.q, a: ans[i] }))),
      { onError: (e) => setErr(`Couldn't mark it. ${e} Your answers are kept.`) });
    setBusy(false);
    if (r) { setRes(r.result); if (!asState(r)) await refresh(); onDone(before); }
  };
  const pass = res && res.score >= 70;
  return (
    <div className="cs-check stack" style={{ gap: 14 }}>
      <div className="row spread">
        <span className="cs-kicker"><Icon name="check" size={16} />Checkpoint · {m.skill}</span>
        {score != null && !res && <span className={`pill ${score >= 70 ? "have" : "miss"}`}>Last score {score}</span>}
      </div>
      {res ? (
        <motion.div className="stack" style={{ gap: 12 }} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
          <div className="row">
            <FitRing value={res.score / 100} size={64} label={`Checkpoint score ${res.score}`} />
            <div className="stack" style={{ gap: 2, flex: 1, minWidth: 180 }}>
              <b className="h4">{pass ? `${m.skill} proven` : "Nearly there"}</b>
              <span className="small">{pass ? "Pip now counts this skill as proven on your profile." : "Score 70+ to prove it. Review and retake any time."}</span>
            </div>
          </div>
          <ul className="cs-feedback">
            {res.feedback.map((f, i) => (
              <li key={i} className={f.correct ? "ok" : "no"}>
                <Icon name={f.correct ? "check" : "alert"} size={16} />
                <span><b>{f.q}</b> {f.correct ? "Correct." : `${f.note}.`} {f.why}</span>
              </li>
            ))}
          </ul>
          <div className="row">
            <Button variant="primary" onClick={onNext}>See your module report<Icon name="arrow" /></Button>
            {!pass && <Button onClick={() => { setRes(null); setAns({}); }}>Retake</Button>}
          </div>
        </motion.div>
      ) : (
        <>
          <p className="small">{m.quiz.length} quick questions. Score 70+ to prove {m.skill}.</p>
          {m.quiz.map((q, i) => (
            <fieldset key={i} className="quiz-q" style={{ margin: 0 }}>
              <legend className="cs-q">{i + 1}. {q.q}</legend>
              <div className="cs-opts">
                {q.options.map((o, k) => (
                  <button type="button" key={k} className="opt-btn" aria-pressed={ans[i] === k} onClick={() => setAns((a) => ({ ...a, [i]: k }))}>
                    <span className="cs-letter" aria-hidden>{"ABCD"[k]}</span>{o}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="row">
            {busy ? <Working label={grading} /> : <Button variant="primary" onClick={submit} disabled={!all}>{err ? "Submit again" : "Check answers"}</Button>}
            {!busy && <Button variant="ghost" onClick={onNext}>Skip for now</Button>}
          </div>
          {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ graphics for the reports (CSS/SVG, no library) */
const LEVEL_NAME: Record<string, string> = { beginner: "Foundations", intermediate: "Intermediate", advanced: "Advanced" };
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** One bar per skill: the checkpoint score against the 70 pass line. Scores come from code (the checkpoint results). */
function ScoreBars({ modules, score, here }: { modules: CourseModule[]; score: (m: CourseModule) => number | undefined; here?: number }) {
  return (
    <ul className="cs-bars" aria-label="Checkpoint score per skill (70 proves it)">
      {modules.map((mm, i) => {
        const sc = score(mm);
        return (
          <li key={i} className={i === here ? "on" : ""}>
            <span className="cs-bar-l">{mm.skill}</span>
            <span className="cs-bar" role="img" aria-label={`${mm.skill}: ${sc == null ? "not taken" : `${sc} of 100`}`}>
              <motion.i className={sc == null ? "" : sc >= 70 ? "pass" : "try"} initial={{ scaleX: 0 }} animate={{ scaleX: (sc ?? 0) / 100 }} transition={stagger(i, 0.08)} />
              <b className="cs-bar-line" aria-hidden />
            </span>
            <span className="cs-bar-v num">{sc == null ? "–" : sc}</span>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ after each checkpoint: what you learned and what's next */
function ModuleReport({ m, mi, modules, score, job, onNext, onRetake }: { m: CourseModule; mi: number; modules: CourseModule[];
  score: (m: CourseModule) => number | undefined; job: string; onNext: () => void; onRetake: () => void }) {
  const sc = score(m);
  const next = modules[mi + 1];
  const done = modules.filter((mm) => score(mm) != null).length;
  return (
    <div className="cs-report">
      <div className="cs-report-head">
        <FitRing value={(sc ?? 0) / 100} size={76} label={sc == null ? "Checkpoint not taken" : `Checkpoint score ${sc}`} />
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <span className="cs-kicker"><Icon name="sparkle" size={16} />Module {mi + 1} report</span>
          <h3 className="cs-title">{m.title}</h3>
          <div className="row tight">
            <span className={`pill ${sc == null ? "neutral" : sc >= 70 ? "have" : "miss"}`}>{m.skill} · {sc == null ? "checkpoint not taken" : sc >= 70 ? `proven, ${sc}/100` : `${sc}/100, retake to prove`}</span>
            {m.level && <span className={`cs-track ${m.level}`}>{LEVEL_NAME[m.level] ?? cap(m.level)}</span>}
          </div>
        </div>
      </div>
      <div className="cs-report-grid">
        <section className="cs-panel">
          <h4>What you learned</h4>
          <ul className="cs-learned">{(m.takeaways?.length ? m.takeaways : [m.goal]).map((t, i) => <li key={i}><Icon name="check" size={14} />{t}</li>)}</ul>
        </section>
        <section className="cs-panel">
          <h4>Where you&apos;ll use it{job ? ` as ${job}` : ""}</h4>
          {m.use_it && <p className="small">{m.use_it}</p>}
          {!!m.asks?.length && <><b className="tiny">Interview questions you can now answer</b>
            <ul className="cs-asks">{m.asks.map((a, i) => <li key={i}><Icon name="chat" size={14} />{a}</li>)}</ul></>}
        </section>
        <section className="cs-panel">
          <h4>Course progress · {done} of {modules.length} checkpoints</h4>
          <ScoreBars modules={modules} score={score} here={mi} />
        </section>
      </div>
      <div className="row spread">
        {next ? <span className="small"><b>Up next:</b> {next.title} ({next.skill})</span> : <span className="small"><b>Last module done.</b> Your course report is next.</span>}
        <div className="row tight">
          {(sc == null || sc < 70) && <Button onClick={onRetake}>{sc == null ? "Take the checkpoint" : "Retake"}</Button>}
          <Button variant="primary" onClick={onNext}>{next ? "Next module" : "Finish course"}<Icon name="arrow" /></Button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ the finished course: overall report and certificate */
function CourseDone({ modules, score, level, job, secs, name, onCheckpoint, onFinish, onRestart }: { modules: CourseModule[];
  score: (m: CourseModule) => number | undefined; level?: string; job: string; secs: number; name: string;
  onCheckpoint: (mi: number) => void; onFinish: () => void; onRestart: () => void }) {
  const scores = modules.map(score);
  const taken = scores.filter((x): x is number => x != null);
  const proven = taken.filter((x) => x >= 70).length;
  const avg = taken.length ? Math.round(taken.reduce((a, b) => a + b, 0) / taken.length) : 0;
  const all = proven === modules.length;
  const track = LEVEL_NAME[level ?? ""] ?? "Course";
  // Level reached, from the checkpoint results: the track's level once every skill is proven.
  const reached = all ? `${track} level${avg >= 90 ? ", with distinction" : ""}` : proven ? `${track} level in ${proven} of ${modules.length} skills` : "Not yet proven";
  const mins = Math.max(1, Math.round(secs / 60));
  return (
    <div className="cs-done">
      <div className={`cs-cert${all ? " full" : ""}`}>
        <span className="cs-kicker"><Icon name="sparkle" size={16} />Course completed</span>
        <h3 className="cs-title">{name ? `${name}, ` : ""}{all ? "every skill proven." : `${proven} of ${modules.length} skills proven.`}</h3>
        <p className="small">{track} track{job ? ` for ${job}` : ""} · {modules.length} modules · {modules.reduce((n, m) => n + m.slides.length, 0)} slides</p>
        <dl className="cs-stats">
          <div><dt>Average score</dt><dd className="num">{taken.length ? avg : "–"}</dd></div>
          <div><dt>Skills proven</dt><dd className="num">{proven}/{modules.length}</dd></div>
          <div><dt>Level reached</dt><dd>{reached}</dd></div>
          <div><dt>Time spent</dt><dd className="num">{mins} min</dd></div>
        </dl>
        <p className="tiny">Issued by Pip from code-graded checkpoints. A practice record, not an accredited certificate.</p>
      </div>
      <section className="cs-panel">
        <h4>Every skill and score</h4>
        <ScoreBars modules={modules} score={score} />
        <div className="row tight" style={{ marginTop: 8 }}>
          {modules.map((mm, mi) => (scores[mi] == null || scores[mi]! < 70) && (
            <Button key={mi} size="sm" onClick={() => onCheckpoint(mi)}>{scores[mi] == null ? "Take" : "Retake"} {mm.skill}</Button>
          ))}
        </div>
      </section>
      <div className="row"><Button variant="primary" onClick={onFinish}>Next: projects<Icon name="arrow" /></Button>
        <Button variant="ghost" onClick={onRestart}><Icon name="reset" />Watch again</Button></div>
    </div>
  );
}

/** Seconds spent with the player open and visible, kept per course for this browser tab. */
function useTimeSpent(key: string) {
  const k = `pip-course-time:${key}`;
  const [secs, setSecs] = useState(() => (typeof window === "undefined" ? 0 : Number(sessionStorage.getItem(k)) || 0));
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return;
      setSecs((x) => { const n = x + 5; sessionStorage.setItem(k, String(n)); return n; });
    }, 5000);
    return () => clearInterval(t);
  }, [k]);
  return secs;
}

/* ------------------------------------------------------------------ the player */
type Step = { mi: number; si: number }; // si = -1: the module's checkpoint; si = -2: its report; mi = -1: course complete

export function CoursePlayer({ modules, checkpoints, counsellor, counsellorName, onSpeaker, onProven, onFinish, level, job = "", courseKey = "" }: {
  modules: CourseModule[]; checkpoints: Record<string, number>; counsellor?: Person; counsellorName: string;
  onSpeaker: (id: string | null) => void; onProven: (before: number) => void; onFinish: () => void;
  level?: string; job?: string; courseKey?: string;
}) {
  const reduce = !!useReducedMotion();
  const { state } = usePip();
  const steps = useMemo<Step[]>(() => [...modules.flatMap((m, mi) => [...m.slides.map((_, si) => ({ mi, si })), { mi, si: -1 }, { mi, si: -2 }]), { mi: -1, si: 0 }], [modules]);
  const [pos, setPos] = useState(0);
  const [dir, setDir] = useState(1);
  const [auto, setAuto] = useState(false);
  const [talking, setTalking] = useState(false);
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0]));
  const run = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  // the player is sized to one screen; bring it into view once so the student never hunts for it
  useEffect(() => { box.current?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" }); }, [courseKey, reduce]);
  const secs = useTimeSpent(courseKey);
  const st = steps[Math.min(pos, steps.length - 1)];
  const m = st.mi >= 0 ? modules[st.mi] : null;
  const slide = m && st.si >= 0 ? m.slides[st.si] : null;
  const score = useCallback((mm: CourseModule) => checkpoints[mm.skill] ?? checkpoints[mm.key], [checkpoints]);

  const hush = useCallback(() => { run.current++; stopSpeaking(); setTalking(false); onSpeaker(null); }, [onSpeaker]);
  useEffect(() => () => { run.current++; stopSpeaking(); onSpeaker(null); }, [onSpeaker]);
  const goTo = useCallback((n: number) => {
    const to = Math.max(0, Math.min(steps.length - 1, n));
    hush(); setDir(to >= pos ? 1 : -1); setPos(to); setSeen((s) => new Set(s).add(to));
    box.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" }); // the whole player in view, never a page scroll per slide
  }, [hush, pos, steps.length, reduce]);

  // Autoplay: narrate the slide, then move on. It stops at a checkpoint, which appears as soon as the last slide ends.
  // Polling hands us new objects every few seconds, so the narration reads them through refs and restarts only on a move.
  const live = useRef({ slide, counsellor });
  useEffect(() => { live.current = { slide, counsellor }; }); // runs before the narration effect below
  useEffect(() => {
    const { slide: sl, counsellor: c } = live.current;
    if (!auto || !sl) { if (auto) { setTalking(false); onSpeaker(null); } return; }
    const me = ++run.current;
    setTalking(true); onSpeaker("maya");
    void speak(sl.notes, undefined, c?.voice ? { voice: c.voice, style: c.voice_style, gender: c.gender } : { voice: "Leda", pitch: 1.1 }).then(() => {
      if (me !== run.current) return;
      setTalking(false); onSpeaker(null);
      setTimeout(() => { if (me === run.current) { setDir(1); setPos(pos + 1); setSeen((s) => new Set(s).add(pos + 1)); } }, reduce ? 200 : 700);
    });
  }, [auto, pos, onSpeaker, reduce]);

  const proven = modules.filter((mm) => (score(mm) ?? 0) >= 70).length;
  const firstOf = (mi: number) => steps.findIndex((x) => x.mi === mi);
  const cpOf = (mi: number) => firstOf(mi) + modules[mi].slides.length;
  const label = slide ? `Slide ${st.si + 1} of ${m!.slides.length}` : m ? (st.si === -1 ? "Checkpoint" : "Module report") : "Complete";
  const canNext = !!slide || st.si === -2;

  return (
    <div ref={box} className="cs-player" onKeyDown={(e) => { if ((e.target as HTMLElement).closest("fieldset, .cs-rail")) return;
      if (e.key === "ArrowRight" && canNext) goTo(pos + 1); if (e.key === "ArrowLeft" && pos > 0) goTo(pos - 1); }}>
      {/* progress rail: modules, their slides and checkpoints */}
      <nav className="cs-rail" aria-label="Course modules">
        {level && <span className={`cs-track ${level}`}>{LEVEL_NAME[level] ?? cap(level)} track</span>}
        <ol>
          {modules.map((mm, mi) => {
            const sc = score(mm), here = st.mi === mi;
            return (
              <li key={mi} className={here ? "on" : ""}>
                <button type="button" className="cs-mod" onClick={() => goTo(firstOf(mi))} aria-current={here ? "step" : undefined}>
                  <span className="cs-mod-ic"><TopicIcon name={mm.icon} size={16} /></span>
                  <span className="cs-mod-t"><b>{mm.title}</b><span>{mm.skill}</span></span>
                </button>
                <div className="cs-dots">
                  {mm.slides.map((_, si) => {
                    const n = firstOf(mi) + si;
                    return <button type="button" key={si} aria-label={`${mm.title}, slide ${si + 1}`} aria-current={pos === n ? "step" : undefined}
                      className={`cs-dot${pos === n ? " cur" : seen.has(n) ? " seen" : ""}`} onClick={() => goTo(n)} />;
                  })}
                  <button type="button" aria-label={`${mm.skill} checkpoint${sc != null ? `, score ${sc}` : ""}`} onClick={() => goTo(cpOf(mi))}
                    className={`cs-cp${sc == null ? "" : sc >= 70 ? " pass" : " try"}${pos === cpOf(mi) || pos === cpOf(mi) + 1 ? " cur" : ""}`}>
                    {sc != null && sc >= 70 ? <Icon name="check" size={12} /> : null}
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
        <p className="cs-rail-sum small" aria-live="polite">{proven} of {modules.length} skills proven</p>
      </nav>

      <div className="cs-main">
        <div className="cs-stage" aria-roledescription="slide" aria-label={m ? `${m.title}: ${label}` : "Course complete"}>
          <div className="cs-stage-top">
            {m ? <span className="cs-chip"><TopicIcon name={m.icon} size={14} />Module {st.mi + 1} of {modules.length} · {m.skill}</span> : <span className="cs-chip">Course</span>}
            <span className="small num">{label}</span>
          </div>
          <AnimatePresence mode="popLayout" custom={dir} initial={false}>
            <motion.div key={pos} className="cs-slide" custom={dir} initial={reduce ? { opacity: 0 } : { opacity: 0, x: dir * 48 }} animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: dir * -48 }} transition={reduce ? { duration: 0.15 } : spring}>
              {slide && m ? <SlideBody s={slide} m={m} reduce={reduce} /> : m && st.si === -1 ? (
                <ModuleCheck m={m} index={st.mi} score={score(m)} onDone={onProven} onNext={() => goTo(pos + 1)} />
              ) : m ? (
                <ModuleReport m={m} mi={st.mi} modules={modules} score={score} job={job} onNext={() => goTo(pos + 1)} onRetake={() => goTo(pos - 1)} />
              ) : (
                <CourseDone modules={modules} score={score} level={level} job={job} secs={secs} name={state?.profile?.name?.split(" ")[0] ?? ""}
                  onCheckpoint={(mi) => goTo(cpOf(mi))} onFinish={onFinish} onRestart={() => goTo(0)} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* the counsellor's voice-over (long notes scroll inside), then play/pause and previous/next */}
        {slide && (
          <div className="cs-voice">
            <span className={`cs-face${talking ? " talking" : ""}`} aria-hidden>
              {counsellor?.face ? <img src={counsellor.face} alt="" /> : <b>{counsellorName.replace(/^Counsellor /, "").charAt(0)}</b>}
            </span>
            <p className="cs-caption" tabIndex={0}><b>{counsellorName}</b>{slide.notes}</p>
          </div>
        )}
        <div className="cs-controls">
          <div className="row tight">
            <Button icon aria-label="Previous" disabled={pos === 0} onClick={() => goTo(pos - 1)}><Icon name="back" /></Button>
            <Button icon aria-label="Next" disabled={!canNext} onClick={() => goTo(pos + 1)}><Icon name="arrow" /></Button>
          </div>
          <div className="progress cs-progress" aria-hidden><motion.i animate={{ scaleX: (pos + 1) / steps.length }} transition={spring} /></div>
          <span className="small num">{Math.round(((pos + 1) / steps.length) * 100)}%</span>
          {slide && (
            <Button variant={auto ? "default" : "primary"} onClick={() => { if (auto) { hush(); setAuto(false); } else setAuto(true); }}>
              <Icon name={auto ? "mute" : "play"} />{auto ? "Pause" : "Play lesson"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
