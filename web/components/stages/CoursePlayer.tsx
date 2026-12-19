"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { api, asState } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { BoardItem, Classmate, CourseDebate, CourseModule, CourseSlide, ModuleResult, Person, PracticeLab, StepShow } from "@/lib/types";
import { listen, speak, speechSupported, stopSpeaking } from "@/lib/voice";
import { castName, type CastNames } from "../graphics/Classroom";
import { FitRing } from "../graphics/FitRing";
import { Button } from "../ui/Button";
import { useCycle, Working } from "../ui/Controls";
import { Icon } from "../ui/Icon";

/* ------------------------------------------------------------------ one fitting icon per skill (chosen in code) */
const SKILL_ICONS: [RegExp, string][] = [
  [/sql|postgres|mysql|database|mongo|oracle|nosql/, "database"], [/excel|spreadsheet|sheets/, "table"],
  [/power ?bi|tableau|looker|dashboard/, "bars"], [/statistic|probabilit|a\/b|hypothesis/, "gauge"],
  [/machine learning|deep learning|\bml\b|\bai\b|llm|nlp|vision/, "wand"], [/analy|visuali|data/, "chart"],
  [/linux|bash|shell|command line|git\b|docker|kubernetes|devops/, "terminal"],
  [/python|java|c\+\+|c#|javascript|typescript|react|node|html|css|program|coding|software|\br\b/, "code"],
  [/cloud|aws|azure|gcp/, "layers"], [/secur|cyber/, "shield"], [/design|figma|ui|ux|photoshop|canva/, "palette"],
  [/market|seo|social media|brand|advertis/, "megaphone"], [/financ|account|budget|audit|tax/, "calculator"],
  [/writ|copy|report/, "pen"], [/communicat|present|public speaking|english|negotiat/, "chat"],
  [/team|leader|collaborat|stakeholder|customer/, "users"], [/project|agile|scrum|plan/, "clipboard"],
  [/research|problem|critical|think/, "bulb"],
];
const BY_TOPIC: Record<string, string> = { code: "code", data: "database", cloud: "layers", design: "palette", people: "users", chart: "chart", shield: "shield", gear: "bolt", book: "book" };
/** The skill decides the icon (so Excel and PostgreSQL never share one); the model's topic is only the fallback. */
export function modIcon(m: { skill: string; key?: string; icon?: string }) {
  const k = `${m.skill} ${m.key ?? ""}`.toLowerCase();
  return SKILL_ICONS.find(([re]) => re.test(k))?.[1] ?? BY_TOPIC[m.icon ?? ""] ?? "book";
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

/* ------------------------------------------------------------------ whiteboard drawings (the model names the parts, code draws them) */
/** A hand-drawn arrow that draws itself in. */
function Scribble({ delay, reduce, vertical }: { delay: number; reduce: boolean; vertical?: boolean }) {
  return (
    <svg className={`wb-arrow${vertical ? " v" : ""}`} viewBox="0 0 56 24" aria-hidden>
      <motion.path d="M3 14 C 18 4, 34 4, 50 12 M42 5 l9 7 -10 4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.6, delay }} />
    </svg>
  );
}

/** One drawn thing: its label, the picture, and a handwritten note that writes itself in. */
function Thing({ it, hi, delay, reduce, big }: { it: BoardItem; hi?: boolean; delay: number; reduce: boolean; big?: boolean }) {
  return (
    <motion.figure className={`wb-thing${hi ? " hi" : ""}${big ? " big" : ""}`} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay }}>
      <figcaption className="wb-label">{it.label}</figcaption>
      <span className="wb-pic" aria-hidden><Icon name={it.shape} size={big ? 52 : 36} /></span>
      {it.note && (
        <motion.span className="wb-note" initial={reduce ? false : { clipPath: "inset(0 100% 0 0)" }} animate={{ clipPath: "inset(0 0% 0 0)" }}
          transition={{ duration: 0.7, delay: delay + 0.35, ease: "easeOut" }}>{it.note}</motion.span>
      )}
    </motion.figure>
  );
}

function Board({ s, reduce }: { s: CourseSlide; reduce: boolean }) {
  const items = s.items ?? [];
  const d = (i: number) => (reduce ? 0 : 0.25 + i * 0.55);
  if (s.layout === "parts" && s.center) {
    const half = Math.ceil(items.length / 2);
    const side = (xs: BoardItem[], from: number, right: boolean) => (
      <div className="wb-side">{xs.map((it, k) => (
        <div key={k} className={`wb-callout${right ? " r" : ""}`}>
          <Thing it={it} hi={s.hi === from + k} delay={d(from + k + 1)} reduce={reduce} />
          <motion.i className="wb-line" aria-hidden initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.4, delay: d(from + k + 1) + 0.2 }} />
        </div>
      ))}</div>
    );
    return (
      <div className="wb wb-parts" role="img" aria-label={`${s.center.label}: ${items.map((x) => x.label + (x.note ? ` (${x.note})` : "")).join(", ")}`}>
        {side(items.slice(0, half), 0, false)}
        <Thing it={{ ...s.center, note: "" }} delay={d(0)} reduce={reduce} big />
        {side(items.slice(half), half, true)}
      </div>
    );
  }
  return (
    <ol className="wb wb-flow" aria-label="Steps in order">
      {items.map((it, i) => (
        <Fragment key={i}>
          {i > 0 && <li className="wb-gap" aria-hidden><Scribble delay={d(i) - 0.2} reduce={reduce} /></li>}
          <li><Thing it={it} hi={s.hi === i} delay={d(i)} reduce={reduce} /></li>
        </Fragment>
      ))}
    </ol>
  );
}

/** A worked step's picture: bars drawn to scale, a fraction worked out (by the server), or labelled chips. */
function Show({ x, reduce }: { x: StepShow; reduce: boolean }) {
  if (x.type === "bars") {
    const max = Math.max(...x.items.map((b) => b.value)) || 1;
    const unit = /^[a-z]{2,}/i.test(x.unit) ? ` ${x.unit}` : x.unit; // "184 tickets", "92%"
    const fmt = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)}${unit}`;
    return (
      <div className="sv-bars" role="img" aria-label={x.items.map((b) => `${b.label} ${fmt(b.value)}`).join(", ")}>
        {x.items.map((b, i) => (
          <Fragment key={i}>
            <span className={`sv-bl${x.hi === i ? " hi" : ""}`}>{b.label}</span>
            <span className="sv-track"><motion.i className={x.hi === i ? "hi" : ""} style={{ width: `${Math.max(4, (b.value / max) * 100)}%` }}
              initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.6, delay: 0.1 * i }} /></span>
            <span className={`sv-bv num${x.hi === i ? " hi" : ""}`}>{fmt(b.value)}</span>
          </Fragment>
        ))}
      </div>
    );
  }
  if (x.type === "calc") return (
    <div className="sv-calc" role="img" aria-label={`${x.top} divided by ${x.bottom} equals ${x.result}`}>
      <span className="sv-frac"><span>{x.top}</span><span>{x.bottom}</span></span><span aria-hidden>=</span><b className="sv-res num">{x.result}</b>
    </div>
  );
  return <ul className="sv-chips">{x.items.map((c, i) => <li key={i}>{c}</li>)}</ul>;
}

/** A worked example, solved one step at a time (all at once with reduced motion). */
function Solve({ s, reduce }: { s: CourseSlide; reduce: boolean }) {
  const steps = s.steps ?? [];
  const [n, setN] = useState(reduce ? steps.length + 1 : 1);
  const end = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (n > 1) end.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" }); }, [n, reduce]);
  useEffect(() => {
    if (n > steps.length) return;
    const t = setTimeout(() => setN((k) => k + 1), 2600);
    return () => clearTimeout(t);
  }, [n, steps.length]);
  return (
    <div className="sv">
      <div className="sv-problem"><span className="cs-kicker"><Icon name="clipboard" size={16} />The task</span><p>{s.problem}</p></div>
      <ol className="sv-steps" aria-live="polite">
        {steps.slice(0, n).map((p, i) => (
          <motion.li key={i} initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
            <span className="cs-num" aria-hidden>{i + 1}</span>
            <div className="sv-body">
              <b>{p.h}<span className="sv-of">Step {i + 1} of {steps.length}</span></b>
              {p.show && <Show x={p.show} reduce={reduce} />}
              {p.note && <span className="wb-note">{p.note}</span>}
            </div>
          </motion.li>
        ))}
      </ol>
      {n > steps.length && s.answer && (
        <motion.p className="sv-answer" initial={reduce ? false : { opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring}>
          <Icon name="bulb" size={20} /><span><b>Answer</b>{s.answer}</span>
        </motion.p>
      )}
      {n <= steps.length && <Button size="sm" className="sv-skip" onClick={() => setN(steps.length + 1)}>Show all steps</Button>}
      <span ref={end} aria-hidden />
    </div>
  );
}

/** A review card: the question, turned over to show the answer. */
function Flashcard({ c }: { c: { front: string; back: string } }) {
  const [flip, setFlip] = useState(false);
  return (
    <li>
      <button type="button" className={`fc${flip ? " flip" : ""}`} aria-pressed={flip} onClick={() => setFlip((f) => !f)}
        aria-label={flip ? `Answer: ${c.back}. Show the question` : `Question: ${c.front}. Show the answer`}>
        <span className="fc-face fc-front" aria-hidden><Icon name="question" size={20} /><span>{c.front}</span><small>Tap to see the answer</small></span>
        <span className="fc-face fc-back" aria-hidden><Icon name="bulb" size={20} /><span>{c.back}</span><small>Tap to see the question</small></span>
      </button>
    </li>
  );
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
            <Icon name={modIcon(m)} size={56} />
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
    case "board":
      return (
        <div className="stack" style={{ gap: 18 }}>
          <h3 className="cs-title">{s.title}</h3>
          <Board s={s} reduce={reduce} />
        </div>
      );
    case "solve":
      return (
        <div className="stack" style={{ gap: 14 }}>
          <h3 className="cs-title">{s.title}</h3>
          <Solve s={s} reduce={reduce} />
        </div>
      );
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
  const { act, state, refresh } = useJia();
  const uid = useId();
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
              <span className="small">{pass ? "JIA now counts this skill as proven on your profile." : "Score 70+ to prove it. Review and retake any time."}</span>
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
            <div key={i} role="group" aria-labelledby={`${uid}q${i}`} className="quiz-q">
              <p id={`${uid}q${i}`} className="cs-q">{i + 1}. {q.q}</p>
              <div className="cs-opts">
                {q.options.map((o, k) => (
                  <button type="button" key={k} className="opt-btn" aria-pressed={ans[i] === k} onClick={() => setAns((a) => ({ ...a, [i]: k }))}>
                    <span className="cs-letter" aria-hidden>{"ABCD"[k]}</span>{o}
                  </button>
                ))}
              </div>
            </div>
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
function ModuleReport({ m, mi, modules, score, job, lab, onNext, onRetake }: { m: CourseModule; mi: number; modules: CourseModule[];
  score: (m: CourseModule) => number | undefined; job: string; lab?: { right: number; total: number }; onNext: () => void; onRetake: () => void }) {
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
            {lab && <span className="pill neutral">Practice lab {lab.right}/{lab.total}</span>}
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
      {!!m.cards?.length && (
        <section className="cs-panel">
          <h4>Review flashcards</h4>
          <ul className="fc-row">{m.cards.map((c, i) => <Flashcard key={i} c={c} />)}</ul>
        </section>
      )}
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
function CourseDone({ modules, score, level, job, secs, name, labs, onCheckpoint, onFinish, onRestart }: { modules: CourseModule[];
  score: (m: CourseModule) => number | undefined; level?: string; job: string; secs: number; name: string; labs: Record<number, { right: number; total: number }>;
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
          {Object.keys(labs).length > 0 && <div><dt>Practice labs</dt><dd className="num">{Object.values(labs).reduce((n, x) => n + x.right, 0)}/{Object.values(labs).reduce((n, x) => n + x.total, 0)}</dd></div>}
        </dl>
        <p className="tiny">A practice record, not an accredited certificate.</p>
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
  const k = `jia-course-time:${key}`;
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

/* ------------------------------------------------------------------ the class's people: faces, names and voices */
type Seat = "maya" | Classmate;
type People = Partial<Record<"maya" | "arif" | "lin" | "sam", Person>>;
const SEAT_FALLBACK: Record<Seat, { pitch?: number; voice?: string; voiceIndex?: number }> = { maya: { voice: "Leda", pitch: 1.1 }, arif: { voiceIndex: 1 }, lin: { voiceIndex: 2 } };
/** The same voice choice as the counsellor's narration: the person's own TTS voice and style, else a device voice. */
const voiceOf = (who: Seat, p?: Person) => (p?.voice ? { voice: p.voice, style: p.voice_style, gender: p.gender } : { ...SEAT_FALLBACK[who], gender: p?.gender });
const nameOf = (who: Seat, people: People, names?: CastNames) => people[who]?.name || names?.[who] || castName(who).split(" ").pop() || who;

function Face({ who, people, names, talking }: { who: Seat; people: People; names?: CastNames; talking?: boolean }) {
  const p = people[who];
  return (
    <span className={`cs-face${talking ? " talking" : ""}`} aria-hidden>
      {p?.face ? <img src={p.face} alt="" /> : <b>{nameOf(who, people, names).charAt(0)}</b>}
    </span>
  );
}

type Line = { who: Seat; text: string };
/** One line of a class exchange: a face, who says it and what. */
function Bubbles({ lines, people, names, said, talking, reduce }: { lines: Line[]; people: People; names?: CastNames; said: number | null; talking: string | null; reduce: boolean }) {
  return (
    <ol className="cs-bubbles">
      {lines.slice(0, said ?? lines.length).map((l, k) => (
        <motion.li key={k} className={`cs-bub${l.who === "lin" ? " alt" : l.who === "maya" ? " me" : ""}`}
          initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={said == null && !reduce ? stagger(k, 0.35) : spring}>
          <Face who={l.who} people={people} names={names} talking={talking === l.who && k === (said ?? 0) - 1} />
          <div><b>{l.who === "maya" ? castName("maya", { maya: nameOf("maya", people, names) }) : `${nameOf(l.who, people, names)} · classmate`}</b><p>{l.text}</p></div>
        </motion.li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ the practice lab: a short work simulation, marked in code */
function Lab({ lab, onScore, onNext }: { lab: PracticeLab; onScore: (right: number, total: number) => void; onNext: () => void }) {
  const [k, setK] = useState(0);
  const [picks, setPicks] = useState<number[]>([]); // the first pick per decision counts
  const [over, setOver] = useState(false);
  const s = lab.steps[k], pick = picks[k];
  const right = picks.filter((p, i) => p === lab.steps[i].answer).length;
  const next = () => { if (k < lab.steps.length - 1) setK(k + 1); else { setOver(true); onScore(right, lab.steps.length); } };
  const say = (i: number) => lab.steps[k].feedback[i] || (i === s.answer ? "Right." : "Not quite.");
  return (
    <div className="cs-lab">
      <section className="stack" style={{ gap: 10, minWidth: 0 }}>
        <span className="cs-kicker"><Icon name="sparkle" size={16} />Practice lab · {lab.title}</span>
        <p className="cs-lead" style={{ fontSize: "var(--fs-body)" }}>{lab.scenario}</p>
        {lab.table && (
          <div className="cs-table"><table>
            <thead><tr>{lab.table.cols.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
            <tbody>{lab.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table></div>
        )}
        {lab.code && (
          <figure className="cs-code" style={{ margin: 0 }}>
            <div className="cs-code-bar" aria-hidden><i /><i /><i /><span>{lab.code.lang || "code"}</span></div>
            <pre aria-label={`${lab.code.lang || "Code"} for the lab`}><code>
              {lab.code.code.split("\n").map((ln, i) => <span key={i} className="cs-ln"><span className="cs-lno" aria-hidden>{i + 1}</span>{highlight(ln, lab.code!.lang)}</span>)}
            </code></pre>
          </figure>
        )}
      </section>
      <section className="cs-panel" aria-live="polite">
        {over ? (
          <div className="stack" style={{ gap: 12 }}>
            <div className="row">
              <FitRing value={right / lab.steps.length} size={64} label={`Practice lab: ${right} of ${lab.steps.length} right`} />
              <div className="stack" style={{ gap: 2, flex: 1, minWidth: 140 }}>
                <b className="h4">{right} of {lab.steps.length} right first time</b>
                <span className="small">Practice only: it doesn&apos;t change your scores.</span>
              </div>
            </div>
            <div className="row tight">
              <Button variant="primary" onClick={onNext}>On to the checkpoint<Icon name="arrow" /></Button>
              <Button onClick={() => { setK(0); setPicks([]); setOver(false); }}>Try again</Button>
            </div>
          </div>
        ) : (
          <fieldset className="stack" style={{ gap: 10, margin: 0, border: 0, padding: 0 }}>
            <legend className="tiny" style={{ padding: 0 }}>Decision {k + 1} of {lab.steps.length}</legend>
            <p className="cs-q">{s.q}</p>
            <div className="stack" style={{ gap: 6 }}>
              {s.options.map((o, i) => (
                <button type="button" key={i} disabled={pick != null} aria-pressed={pick === i}
                  className={`opt-btn${pick == null ? "" : i === s.answer ? " ok" : pick === i ? " no" : ""}`}
                  onClick={() => setPicks((p) => { const n = [...p]; n[k] = i; return n; })}>
                  <span className="cs-letter" aria-hidden>{"ABC"[i]}</span>{o}
                </button>
              ))}
            </div>
            {pick != null && (
              <motion.p className={`cs-labfb ${pick === s.answer ? "ok" : "no"}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                <Icon name={pick === s.answer ? "check" : "alert"} size={14} />
                <span>{say(pick)}{pick !== s.answer && <> <b>Better: {s.options[s.answer]}.</b> {s.feedback[s.answer]}</>}</span>
              </motion.p>
            )}
            <div className="row tight">
              {pick != null && <Button variant="primary" onClick={next}>{k < lab.steps.length - 1 ? "Next decision" : "See your result"}<Icon name="arrow" /></Button>}
              {pick == null && <Button variant="ghost" onClick={onNext}>Skip the lab</Button>}
            </div>
          </fieldset>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ the closing roundtable debate */
const debateLines = (d: CourseDebate): Line[] => [0, 1].flatMap((i) => (["arif", "lin"] as const).flatMap((who): Line[] => (d[who].turns[i] ? [{ who, text: d[who].turns[i] }] : [])));

function Debate({ d, people, names, said, talking, reduce, onNext }: { d: CourseDebate; people: People; names?: CastNames; said: number | null; talking: string | null; reduce: boolean; onNext: () => void }) {
  const { act } = useJia();
  const [side, setSide] = useState<Classmate | "both" | null>(null);
  const [text, setText] = useState("");
  const [fb, setFb] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const send = async () => {
    if (!side) return;
    setBusy(true); setErr("");
    const r = await act(() => api.courseDebate(side, text), { onError: (m) => setErr(`Couldn't reach ${nameOf("maya", people, names)}. ${m} Your argument is kept.`) });
    setBusy(false);
    if (r) setFb(r.feedback);
  };
  const lines = debateLines(d);
  const heard = (said ?? lines.length) >= lines.length;
  return (
    <div className="cs-debate">
      <section className="stack" style={{ gap: 10, minWidth: 0 }}>
        <span className="cs-kicker"><Icon name="chat" size={16} />Roundtable debate</span>
        <h3 className="cs-title" style={{ fontSize: "var(--fs-h4)" }}>{d.q}</h3>
        <Bubbles lines={lines} people={people} names={names} said={said} talking={talking} reduce={reduce} />
      </section>
      <section className="cs-panel" aria-live="polite" style={{ opacity: heard ? 1 : 0.6 }}>
        <h4>Your turn</h4>
        {fb ? (
          <div className="stack" style={{ gap: 10 }}>
            <div className="cs-bub me"><Face who="maya" people={people} names={names} /><div><b>{castName("maya", { maya: nameOf("maya", people, names) })}</b><p>{fb}</p></div></div>
            <div className="row tight"><Button variant="primary" onClick={onNext}>See your course report<Icon name="arrow" /></Button>
              <Button variant="ghost" onClick={() => setFb("")}>Argue again</Button></div>
          </div>
        ) : (
          <>
            <div className="stack" role="radiogroup" aria-label="Your side" style={{ gap: 6 }}>
              {([["arif", d.arif.side], ["lin", d.lin.side], ["both", "Both have a point"]] as const).map(([k, l]) => (
                <button type="button" key={k} role="radio" aria-checked={side === k} aria-pressed={side === k} className="opt-btn" onClick={() => setSide(k)}>
                  {l}{k !== "both" && <span className="tiny"> · with {nameOf(k, people, names)}</span>}
                </button>
              ))}
            </div>
            <label className="tiny" htmlFor="cs-arg">Your argument (optional, 1 to 3 sentences)</label>
            <textarea id="cs-arg" className="textarea" rows={3} maxLength={400} value={text} onChange={(e) => setText(e.target.value)}
              placeholder="Say why, with an example from a project or the job." style={{ minHeight: 0, resize: "none" }} />
            <div className="row tight">
              {busy ? <Working label={`${nameOf("maya", people, names)} is reading your argument…`} /> : (
                <Button variant="primary" disabled={!side} onClick={send}>{err ? "Send again" : "Get feedback"}</Button>
              )}
              {!busy && <Button variant="ghost" onClick={onNext}>Skip the debate</Button>}
            </div>
            {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
          </>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ the course's cover: what it is, how hard, what it teaches */
type Planned = { key: string; skill: string };
/** Minutes, computed in code: about 45 s a slide (narration + reading), 30 s a classmate's question, 3 min a lab,
 *  2 min a checkpoint, 4 min for the debate. A module still being written counts as the average of the written ones. */
function estMinutes(modules: CourseModule[], pending: number, debate: boolean) {
  const one = (m: CourseModule) => m.slides.length * 0.75 + (m.chat?.length ?? 0) * 0.5 + (m.lab ? 3 : 0) + 2;
  const t = modules.reduce((n, m) => n + one(m), 0);
  return Math.max(5, Math.round((t + (modules.length ? (t / modules.length) * pending : 0) + (debate ? 4 : 0)) / 5) * 5);
}

function Cover({ modules, pending, level, jobTitle, company, debate, people, names, reduce, onStart }: { modules: CourseModule[]; pending: Planned[];
  level?: string; jobTitle?: string; company?: string; debate: boolean; people: People; names?: CastNames; reduce: boolean; onStart: () => void }) {
  const lvl = Math.max(0, ["beginner", "intermediate", "advanced"].indexOf(level ?? "intermediate"));
  const all = modules.length + pending.length;
  const learn = modules.flatMap((m) => (m.goal ? [m.goal] : m.takeaways?.slice(0, 1) ?? [])).slice(0, 5);
  const pop = (i: number) => (reduce ? {} : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: stagger(i, 0.06) });
  return (
    <div className="cs-cover">
      <div className="cs-cover-hero">
        <div className="cs-cover-badge" aria-hidden><Icon name="cap" size={40} /></div>
        <div className="stack" style={{ gap: 6, minWidth: 0 }}>
          <span className="cs-kicker"><Icon name="briefcase" size={16} />{company ? `Your ${company} course` : "Your course"}</span>
          <h3 className="cs-cover-title">{jobTitle || "Job readiness"}: {all}-skill prep course</h3>
          <div className="row tight">
            <span className={`cs-track ${level ?? "intermediate"}`}>
              <span className="cs-meter" aria-hidden>{[0, 1, 2].map((k) => <i key={k} className={k <= lvl ? "on" : ""} />)}</span>
              {LEVEL_NAME[level ?? ""] ?? "Intermediate"} track
            </span>
            <span className="cs-face-sm"><Face who="maya" people={people} names={names} /><span className="small">Taught by <b>{castName("maya", { maya: nameOf("maya", people, names) })}</b></span></span>
          </div>
        </div>
      </div>
      <dl className="cs-cover-stats">
        <div><dt><Icon name="layers" size={16} />Modules</dt><dd className="num">{all}</dd></div>
        <div><dt><Icon name="clock" size={16} />Time</dt><dd className="num">~{estMinutes(modules, pending.length, debate)} min</dd></div>
        <div><dt><Icon name="target" size={16} />Checkpoints</dt><dd className="num">{all} · pass 70+</dd></div>
        <div><dt><Icon name="users" size={16} />Class</dt><dd>Labs{debate ? " + debate" : ""}</dd></div>
      </dl>
      <div className="cs-cover-grid">
        <section className="cs-panel" aria-label="Modules">
          <h4>Modules</h4>
          <ol className="cs-cover-mods">
            {modules.map((m, i) => (
              <motion.li key={m.key} {...pop(i)}>
                <span className="cs-mod-ic"><Icon name={modIcon(m)} size={16} /></span>
                <span className="cs-mod-t"><b>{m.title}</b><span>{m.skill} · {m.slides.length} slides{m.lab ? " · lab" : ""}</span></span>
              </motion.li>
            ))}
            {pending.map((o) => (
              <li key={o.key} className="pending">
                <span className="cs-mod-ic"><Icon name={modIcon(o)} size={16} /></span>
                <span className="cs-mod-t"><b>{o.skill}</b><span><span className="spin" aria-hidden /> Being written</span></span>
              </li>
            ))}
          </ol>
        </section>
        <section className="cs-panel" aria-label="What you will learn">
          <h4>What you&apos;ll learn</h4>
          <ul className="cs-learned">{learn.map((t, i) => <li key={i}><Icon name="check" size={14} />{t}</li>)}</ul>
          <p className="tiny">70+ on a checkpoint proves the skill.</p>
        </section>
      </div>
      <div className="row"><Button variant="primary" size="lg" onClick={onStart}><Icon name="play" />Start the course</Button></div>
    </div>
  );
}

/* ------------------------------------------------------------------ the player */
// The step list: each module's slides with its classmates' questions after their slides, then its practice lab,
// checkpoint and report; then the course's debate and the completion page. Prev/next and the progress bar walk it.
type Step = { mi: number; t: "cover" | "slide" | "chat" | "lab" | "check" | "report" | "wait" | "debate" | "done"; i: number };
const LABEL: Record<Step["t"], string> = { cover: "Course overview", slide: "", chat: "A classmate asks", lab: "Practice lab", check: "Checkpoint", report: "Module report",
  wait: "Being written", debate: "Roundtable debate", done: "Complete" };

export function CoursePlayer({ modules, checkpoints, people, names, debate, onSpeaker, onProven, onFinish, level, job = "", courseKey = "",
  pending = [], jobTitle, company }: {
  modules: CourseModule[]; checkpoints: Record<string, number>; people: People; names?: CastNames; debate?: CourseDebate | null;
  onSpeaker: (id: string | null) => void; onProven: (before: number) => void; onFinish: () => void;
  level?: string; job?: string; courseKey?: string;
  /** Modules still being written: shown as placeholders; the player waits at the end of the written ones. */
  pending?: Planned[]; jobTitle?: string; company?: string;
}) {
  const reduce = !!useReducedMotion();
  const { state, ask } = useJia();
  const waiting = pending.length > 0;
  const [hearing, setHearing] = useState<string | null>(null); // the student's spoken question while "Ask JIA" listens
  const stopListen = useRef<() => void>(() => {});
  const steps = useMemo<Step[]>(() => [{ mi: -1, t: "cover", i: 0 },
    ...modules.flatMap((m, mi): Step[] => [
      ...m.slides.flatMap((_, si): Step[] => [{ mi, t: "slide", i: si }, ...(m.chat ?? []).flatMap((c, ci): Step[] => (c.after === si ? [{ mi, t: "chat", i: ci }] : []))]),
      ...(m.lab ? [{ mi, t: "lab", i: 0 } as Step] : []), { mi, t: "check", i: 0 }, { mi, t: "report", i: 0 }]),
    ...(waiting ? [{ mi: -1, t: "wait", i: 0 } as Step] : [...(debate ? [{ mi: -1, t: "debate", i: 0 } as Step] : []), { mi: -1, t: "done", i: 0 } as Step])], [modules, debate, waiting]);
  const [pos, setPos] = useState(0);
  const [dir, setDir] = useState(1);
  const [auto, setAuto] = useState(false);
  const [talking, setTalking] = useState<string | null>(null);
  const [said, setSaid] = useState<number | null>(null); // lines of a class exchange shown so far while it is voiced; null: all
  const [labs, setLabs] = useState<Record<number, { right: number; total: number }>>({});
  const [seen, setSeen] = useState<Set<number>>(() => new Set([0]));
  const run = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  // Full screen: the Fullscreen API on the player; where it is missing (iPhone Safari) the player still covers the page.
  const [full, setFull] = useState(false);
  useEffect(() => {
    const f = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const toggleFull = () => {
    if (full) { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); setFull(false); return; }
    setFull(true);
    box.current?.requestFullscreen?.().catch(() => {});
  };
  // the player is sized to one screen; bring it into view once so the student never hunts for it
  useEffect(() => { box.current?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" }); }, [courseKey, reduce]);
  const secs = useTimeSpent(courseKey);
  const st = steps[Math.min(pos, steps.length - 1)];
  const m = st.mi >= 0 ? modules[st.mi] : null;
  const slide = m && st.t === "slide" ? m.slides[st.i] : null;
  const chat = m && st.t === "chat" ? m.chat?.[st.i] : undefined;
  const lines: Line[] = slide ? [{ who: "maya", text: slide.notes }] : chat ? [{ who: chat.asker, text: chat.q }, { who: "maya", text: chat.a }]
    : st.t === "debate" && debate ? debateLines(debate) : [];
  const score = useCallback((mm: CourseModule) => checkpoints[mm.skill] ?? checkpoints[mm.key], [checkpoints]);

  const hush = useCallback(() => { run.current++; stopSpeaking(); setTalking(null); setSaid(null); onSpeaker(null); }, [onSpeaker]);
  useEffect(() => () => { run.current++; stopSpeaking(); onSpeaker(null); }, [onSpeaker]);
  const goTo = useCallback((n: number) => {
    const to = Math.max(0, Math.min(steps.length - 1, n));
    hush(); if (auto) setSaid(0); setDir(to >= pos ? 1 : -1); setPos(to); setSeen((s) => new Set(s).add(to));
    box.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" }); // the whole player in view, never a page scroll per slide
  }, [hush, auto, pos, steps.length, reduce]);

  // Autoplay: voice the step's lines in turn (the counsellor's narration, a classmate's question and its answer, the
  // debate), each in its speaker's own voice, then move on. It waits at a lab, a checkpoint and the student's debate turn.
  // Polling hands us new objects every few seconds, so the voices read them through refs and restart only on a move.
  const live = useRef({ lines, people, t: st.t });
  useEffect(() => { live.current = { lines, people, t: st.t }; }); // runs before the voice effect below
  useEffect(() => {
    const { lines: ls, people: pp, t } = live.current;
    if (!auto || !ls.length) { if (auto) { setTalking(null); setSaid(null); onSpeaker(null); } return; }
    const me = ++run.current;
    void (async () => {
      for (let k = 0; k < ls.length; k++) {
        if (me !== run.current) return;
        setSaid(k + 1); setTalking(ls[k].who); onSpeaker(ls[k].who);
        await speak(ls[k].text, undefined, voiceOf(ls[k].who, pp[ls[k].who]));
      }
      if (me !== run.current) return;
      setTalking(null); setSaid(null); onSpeaker(null);
      if (t === "debate") return; // the student's turn
      setTimeout(() => { if (me === run.current) { setDir(1); setSaid(0); setPos(pos + 1); setSeen((s) => new Set(s).add(pos + 1)); } }, reduce ? 200 : 700);
    })();
  }, [auto, pos, onSpeaker, reduce]);

  // "Ask JIA" on a slide: the student's spoken question (typed in the chat where the browser can't listen), about this slide
  const askAboutSlide = () => {
    if (!slide || !m) return;
    if (hearing !== null) { stopListen.current(); return; }
    hush(); setAuto(false);
    const about = `(About the slide "${slide.title}" in my ${m.skill} lesson)`;
    if (!speechSupported()) { ask(`${about} Can you explain it more simply, with an everyday example?`); return; }
    let heard = "";
    setHearing("");
    stopListen.current = listen((t) => { heard = t; setHearing(t); }, () => { setHearing(null); if (heard.trim()) ask(`${about} ${heard.trim()}`, { voice: true }); });
  };
  useEffect(() => () => stopListen.current(), []);

  const proven = modules.filter((mm) => (score(mm) ?? 0) >= 70).length;
  const firstOf = (mi: number) => steps.findIndex((x) => x.mi === mi);
  const cpOf = (mi: number) => steps.findIndex((x) => x.mi === mi && x.t === "check");
  const debateAt = steps.findIndex((x) => x.t === "debate");
  const label = slide ? `Slide ${st.i + 1} of ${m!.slides.length}` : LABEL[st.t];
  const canNext = st.t !== "check" && st.t !== "done" && st.t !== "wait";
  // Arrow keys move through the slides from anywhere on the page, not only once focus is inside the player,
  // except while typing or answering (fields, quizzes, the debate) or when a dialog is open.
  const keys = useRef({ canNext, pos, goTo });
  keys.current = { canNext, pos, goTo };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=true], fieldset, .quiz-q, .cs-rail, .cs-debate, [role=dialog], [role=slider], [role=tablist]")) return;
      const k = keys.current;
      if (e.key === "ArrowRight" && k.canNext) { e.preventDefault(); k.goTo(k.pos + 1); }
      if (e.key === "ArrowLeft" && k.pos > 0) { e.preventDefault(); k.goTo(k.pos - 1); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  return (
    <div ref={box} className={`cs-player${full ? " is-full" : ""}`} onKeyDown={(e) => { if (e.key === "Escape" && full && !document.fullscreenElement) { toggleFull(); return; }
      }}>
      {/* progress rail: modules, their slides, classmates' questions, labs and checkpoints, then the debate */}
      <nav className="cs-rail" aria-label="Course modules">
        {level && <span className={`cs-track ${level}`}>{LEVEL_NAME[level] ?? cap(level)} track</span>}
        <ol>
          <li className={st.t === "cover" ? "on" : ""}>
            <button type="button" className="cs-mod" onClick={() => goTo(0)} aria-current={st.t === "cover" ? "step" : undefined}>
              <span className="cs-mod-ic"><Icon name="cap" size={16} /></span>
              <span className="cs-mod-t"><b>Course overview</b><span>What you&apos;ll learn</span></span>
            </button>
          </li>
          {modules.map((mm, mi) => {
            const sc = score(mm), here = st.mi === mi;
            return (
              <li key={mi} className={here ? "on" : ""}>
                <button type="button" className="cs-mod" onClick={() => goTo(firstOf(mi))} aria-current={here ? "step" : undefined}>
                  <span className="cs-mod-ic"><Icon name={modIcon(mm)} size={16} /></span>
                  <span className="cs-mod-t"><b>{mm.title}</b><span>{mm.skill}</span></span>
                </button>
                <div className="cs-dots">
                  {steps.map((x, n) => x.mi === mi && (x.t === "slide" || x.t === "chat" || x.t === "lab") && (
                    <button type="button" key={n} aria-current={pos === n ? "step" : undefined} onClick={() => goTo(n)}
                      aria-label={`${mm.title}, ${x.t === "slide" ? `slide ${x.i + 1}` : LABEL[x.t].toLowerCase()}`}
                      className={`cs-dot ${x.t}${pos === n ? " cur" : seen.has(n) ? " seen" : ""}`} />
                  ))}
                  <button type="button" aria-label={`${mm.skill} checkpoint${sc != null ? `, score ${sc}` : ""}`} onClick={() => goTo(cpOf(mi))}
                    className={`cs-cp${sc == null ? "" : sc >= 70 ? " pass" : " try"}${pos === cpOf(mi) || pos === cpOf(mi) + 1 ? " cur" : ""}`}>
                    {sc != null && sc >= 70 ? <Icon name="check" size={12} /> : null}
                  </button>
                </div>
              </li>
            );
          })}
          {pending.map((o) => (
            <li key={o.key} className={`pending${st.t === "wait" && o === pending[0] ? " on" : ""}`} aria-busy="true">
              <div className="cs-mod">
                <span className="cs-mod-ic"><Icon name={modIcon(o)} size={16} /></span>
                <span className="cs-mod-t"><b>{o.skill}</b><span>Being written…</span></span>
              </div>
              <div className="cs-dots" aria-hidden>{[0, 1, 2, 3, 4].map((k) => <i key={k} className="cs-dot cs-skel" />)}</div>
            </li>
          ))}
          {debate && !waiting && (
            <li className={st.t === "debate" ? "on" : ""}>
              <button type="button" className="cs-mod" onClick={() => goTo(debateAt)} aria-current={st.t === "debate" ? "step" : undefined}>
                <span className="cs-mod-ic"><Icon name="chat" size={16} /></span>
                <span className="cs-mod-t"><b>Roundtable debate</b><span>With your classmates</span></span>
              </button>
            </li>
          )}
        </ol>
        <p className="cs-rail-sum small" aria-live="polite">{proven} of {modules.length} skills proven</p>
      </nav>

      <div className="cs-main">
        <div className="cs-stage" aria-roledescription="slide" aria-label={m ? `${m.title}: ${label}` : label}>
          <div className="cs-stage-top">
            {m ? <span className="cs-chip"><Icon name={modIcon(m)} size={14} />Module {st.mi + 1} of {modules.length + pending.length} · {m.skill}</span> : <span className="cs-chip"><Icon name="cap" size={14} />{company ? `${company} course` : "Course"}</span>}
            <span className="small num">{label}</span>
          </div>
          <AnimatePresence mode="popLayout" custom={dir} initial={false}>
            <motion.div key={`${pos}-${st.t}-${st.mi}`} className="cs-slide" custom={dir} initial={reduce ? { opacity: 0 } : { opacity: 0, x: dir * 48 }} animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: dir * -48 }} transition={reduce ? { duration: 0.15 } : spring}>
              {st.t === "cover" ? (
                <Cover modules={modules} pending={pending} level={level} jobTitle={jobTitle} company={company} debate={!!debate} people={people} names={names}
                  reduce={reduce} onStart={() => goTo(1)} />
              ) : st.t === "wait" ? (
                <div className="cs-wait" role="status">
                  <span className="cs-mod-ic"><Icon name={modIcon(pending[0])} size={28} /></span>
                  <h3 className="cs-title">Module {modules.length + 1}: {pending[0].skill}</h3>
                  <p className="small"><span className="spin" aria-hidden /> {nameOf("maya", people, names)} is still writing it. It opens here by itself as soon as it is ready.</p>
                  <div className="cs-skel-slide" aria-hidden><i /><i /><i /></div>
                </div>
              ) : slide && m ? <SlideBody s={slide} m={m} reduce={reduce} /> : chat ? (
                <div className="stack" style={{ gap: 14 }}>
                  <span className="cs-kicker"><Icon name="chat" size={16} />A classmate asks</span>
                  <Bubbles lines={lines} people={people} names={names} said={said} talking={talking} reduce={reduce} />
                </div>
              ) : m && st.t === "lab" && m.lab ? (
                <Lab lab={m.lab} onNext={() => goTo(pos + 1)} onScore={(right, total) => setLabs((x) => ({ ...x, [st.mi]: { right, total } }))} />
              ) : m && st.t === "check" ? (
                <ModuleCheck m={m} index={st.mi} score={score(m)} onDone={onProven} onNext={() => goTo(pos + 1)} />
              ) : m ? (
                <ModuleReport m={m} mi={st.mi} modules={modules} score={score} job={job} lab={labs[st.mi]} onNext={() => goTo(pos + 1)} onRetake={() => goTo(pos - 1)} />
              ) : st.t === "debate" && debate ? (
                <Debate d={debate} people={people} names={names} said={said} talking={talking} reduce={reduce} onNext={() => goTo(pos + 1)} />
              ) : (
                <CourseDone modules={modules} score={score} level={level} job={job} secs={secs} name={state?.profile?.name?.split(" ")[0] ?? ""} labs={labs}
                  onCheckpoint={(mi) => goTo(cpOf(mi))} onFinish={onFinish} onRestart={() => goTo(0)} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* the counsellor's voice-over (long notes scroll inside), then play/pause and previous/next */}
        {slide && (
          <div className="cs-voice">
            <Face who="maya" people={people} names={names} talking={talking === "maya"} />
            <p className="cs-caption" tabIndex={0}><b>{castName("maya", { maya: nameOf("maya", people, names) })}</b>{slide.notes}</p>
            <Button size="sm" className="cs-ask" aria-pressed={hearing !== null} onClick={askAboutSlide}
              title={hearing !== null ? "Stop listening" : "Ask JIA about this slide"}>
              <Icon name="mic" size={16} /><span aria-live="polite">{hearing === null ? "Ask JIA" : hearing ? `“${hearing.slice(-40)}”` : "Listening…"}</span>
            </Button>
          </div>
        )}
        <div className="cs-controls">
          <div className="row tight">
            <Button icon aria-label="Previous" disabled={pos === 0} onClick={() => goTo(pos - 1)}><Icon name="back" /></Button>
            <Button icon aria-label="Next" disabled={!canNext} onClick={() => goTo(pos + 1)}><Icon name="arrow" /></Button>
          </div>
          <div className="progress cs-progress" aria-hidden><motion.i animate={{ scaleX: (pos + 1) / steps.length }} transition={spring} /></div>
          <span className="small num">{Math.round(((pos + 1) / steps.length) * 100)}%</span>
          <Button icon aria-label={full ? "Exit full screen" : "Full screen"} title={full ? "Exit full screen (Esc)" : "Full screen"} aria-pressed={full} onClick={toggleFull}>
            <Icon name={full ? "minimize" : "maximize"} /></Button>
          {lines.length > 0 && (
            <Button variant={auto ? "default" : "primary"} onClick={() => { if (auto) { hush(); setAuto(false); } else { setSaid(0); setAuto(true); } }}>
              <Icon name={auto ? "mute" : "play"} />{auto ? "Pause" : st.t === "debate" ? "Play the debate" : "Play lesson"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
