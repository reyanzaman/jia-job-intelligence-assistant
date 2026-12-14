"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { api } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Choice, Decision, JobCard } from "@/lib/types";
import { ChanceDial } from "../graphics/ChanceDial";
import { Button } from "../ui/Button";
import { InfoTip } from "../ui/Controls";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { Logo } from "./Jobs";
import { BatchStrip, NextBatch } from "./NextBatch";
import "@/app/styles/jobs.css";

const IMP = { critical: "warn", high: "miss", preferred: "neutral" } as const;
/** Jia's call per job, computed in chance.py (older sessions: prepare when it adds 5+ points). */
const rec = (d: Decision): Choice => d.verdict ?? (d.gain >= 5 && !d.overqualified ? "prepare" : "apply");
const times = (a: number, b: number) => (a >= 0.5 && b / a >= 1.15 ? ` (×${(b / a).toFixed(1)})` : "");

function DecisionCard({ job, d, choice, onChoice, i, fresh, flash }: { job: JobCard | undefined; d: Decision; choice: Choice; onChoice: (c: Choice) => void; i: number; fresh?: boolean; flash?: boolean }) {
  return (
    <motion.article className={`card decision${flash ? " flash" : ""}`} layoutId={job ? `job-${job.id}` : undefined} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={stagger(i, 0.08)}>
      <div className="row" style={{ flexWrap: "nowrap" }}>
        {job && <Logo job={job} size={44} />}
        <div style={{ minWidth: 0, flex: 1 }}>
          <h3 className="h4" style={{ fontSize: "var(--t-17)" }}>{job?.title ?? "Job"}</h3>
          <div className="small">{job?.company}{job?.location ? ` · ${job.location}` : ""}</div>
        </div>
        {fresh && <span className="pill brand">New</span>}
        <span className="band" data-b={d.now.band}>{d.now.band}</span>
      </div>
      <div className="dials">
        <ChanceDial value={d.now.chance} range={d.now.range} label="Apply now" tone="muted" />
        <span className="arrow" aria-hidden>→</span>
        <ChanceDial value={d.prepared.chance} range={d.prepared.range} label="After preparing" tone="mint" />
      </div>
      {d.gain > 0 && (
        <p className="small" style={{ textAlign: "center" }}>
          <b className="num" style={{ color: "var(--mint-ink)" }}>+<CountUp to={d.gain} /> points{times(d.now.chance, d.prepared.chance)}</b> in about {d.prep_days} days
        </p>
      )}
      {d.overqualified ? (
        <div className="note-box over" role="note"><Icon name="up" size={16} /><span><b>Overqualified.</b> Try more senior roles.</span></div>
      ) : d.next_step ? (
        <div className="note-box" role="note"><Icon name="sparkle" size={16} /><span><b>Next step:</b> {d.next_step}</span></div>
      ) : null}
      {d.now.stops.length > 0 && d.now.stops.map((s) => <div key={s} className="warn" style={{ display: "flex", gap: 8, padding: "8px 12px", borderRadius: 10, background: "var(--red-soft)", color: "var(--red-ink)", fontSize: 13 }} role="note"><Icon name="alert" size={15} />{s}</div>)}
      {d.drivers.length > 0 && (
        <div>
          <div className="tiny" style={{ marginBottom: 6, fontWeight: 600 }}>What moves the number</div>
          <div className="bars">
            {d.drivers.map((x) => (
              <div className="bar" key={x.label}>
                <span>{x.label}</span>
                <span className="track"><motion.span className="fill" style={{ background: "var(--mint)" }} initial={{ scaleX: 0 }} animate={{ scaleX: Math.min(1, x.gain / 30) }} transition={{ ...spring, duration: 0.8 }} /></span>
                <span className="num tiny">+{x.gain} pts</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {d.gaps.length > 0 && (
        <div>
          <div className="tiny" style={{ marginBottom: 6, fontWeight: 600 }}>Gaps</div>
          <div className="chips" style={{ gap: 4 }}>{d.gaps.map((g) => <span key={g.skill} className={`pill ${IMP[g.importance]}`}>{g.skill} · {g.importance}</span>)}</div>
        </div>
      )}
      <div className="row spread" style={{ borderTop: "1px solid var(--line)", paddingTop: 16 }}>
        <span className="suggest">Jia suggests <b>{rec(d) === "prepare" ? "Prepare first" : "Apply now"}</b></span>
        <Segmented<Choice> label={`Plan for ${job?.title ?? "job"}`} value={choice} onChange={onChoice} options={[{ value: "apply", label: "Apply now" }, { value: "prepare", label: "Prepare first" }]} />
      </div>
    </motion.article>
  );
}

export function Decide() {
  const { state, act, pending, go } = useJia();
  const a = state?.analysis;
  // Only the student's own picks live here; the rest come from the saved plan, then Jia's suggestion. A new batch merges in.
  const [picked, setPicked] = useState<Record<string, Choice>>({});
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const reduce = useReducedMotion();
  if (!state || !a) {
    return <div className="soon"><p className="h4">No analysis yet</p><p className="small">Pick some jobs on the board first.</p>
      <Button onClick={() => go("jobs")}>Go to Jobs<Icon name="arrow" /></Button></div>;
  }
  const byId = Object.fromEntries(state.jobs.map((j) => [j.id, j]));
  const b = state.batch;
  const planned = state.plan ?? {};
  // A later batch shows its new jobs first; earlier ones keep their saved choices.
  const ids = Object.keys(a.decisions).sort((x, y) => Number(x in planned) - Number(y in planned));
  const choices: Record<string, Choice> = Object.fromEntries(ids.map((id) => [id, picked[id] ?? planned[id] ?? rec(a.decisions[id])]));
  const prep = ids.filter((id) => choices[id] === "prepare").length;
  // "Select recommended" (owner's rule): apply where the chance now is above 50%, prepare first everywhere else.
  const recommended = Object.fromEntries(ids.map((id) => [id, a.decisions[id].now.chance > 50 ? "apply" : "prepare"])) as Record<string, Choice>;
  const selectRecommended = () => {
    if (reduce) { setPicked((x) => ({ ...x, ...recommended })); return; }
    ids.forEach((id, k) => setTimeout(() => { setPicked((x) => ({ ...x, [id]: recommended[id] })); setFlash(id); }, k * 140));
    setTimeout(() => setFlash(null), ids.length * 140 + 500);
  };
  const allAs = (c: Choice | "rec") => setPicked(Object.fromEntries(ids.map((id) => [id, c === "rec" ? recommended[id] : c])));
  const every = (c: Choice | "rec") => ids.length > 0 && ids.every((id) => choices[id] === (c === "rec" ? recommended[id] : c));
  const lift = a.summary.avg_prepared - a.summary.avg_now;
  return (
    <div className="stack-lg">
      <header className="stack" style={{ gap: 12 }}>
        <span className="eyebrow">Step 4 · Apply or prepare</span>
        <h1 className="display">Apply now, or prepare first?</h1>
        <p className="lead" style={{ maxWidth: 680 }}>Pick a plan for each job.{" "}
          <InfoTip label="How Jia suggests">Chances are Jia&apos;s estimate of an interview callback, computed in code: a guide, not a promise. Jia suggests preparing when a high or critical skill is missing, your chance now is under 25%, and preparing adds 5+ points. Days: about a week of evenings per skill, for up to 3 skills. When you apply, send about 3 at a time, each one tailored.</InfoTip></p>
      </header>
      {b && b.of > 1 && (b.unplanned > 0 || !b.left ? <BatchStrip b={b} /> : <NextBatch inline />)}

      <div className="kpis">
        <div className="kpi"><b><CountUp to={a.summary.avg_now} suffix="%" /></b><span>Average chance now</span></div>
        <div className="kpi"><b style={{ color: "var(--mint-ink)" }}><CountUp to={a.summary.avg_prepared} suffix="%" /></b><span>After preparing</span>
          {lift >= 0.5 && <span className="pill have num jump">▲ +{Math.round(lift)} pts{times(a.summary.avg_now, a.summary.avg_prepared)}</span>}</div>
        <div className="kpi"><b><CountUp to={a.summary.prep_days} /></b><span>Days to prepare, per job</span></div>
      </div>

      <section className="stack" aria-label="Your plan per job">
        <div className="plan-actions" role="group" aria-label="Choose for every job">
          <Button size="sm" variant={every("rec") ? "primary" : "default"} aria-pressed={every("rec")} onClick={selectRecommended}
            title="Apply now where your chance is above 50%; prepare first for every other job">
            <Icon name="wand" />Select recommended
          </Button>
          <Button size="sm" variant={every("prepare") && !every("rec") ? "primary" : "default"} aria-pressed={every("prepare")} onClick={() => allAs("prepare")}>Prepare for all</Button>
          <Button size="sm" variant={every("apply") && !every("rec") ? "primary" : "default"} aria-pressed={every("apply")} onClick={() => allAs("apply")}>Apply to all</Button>
        </div>
        <div className="grid-2">
          {ids.map((id, i) => (
            <DecisionCard key={id} job={byId[id]} d={a.decisions[id]} i={i} choice={choices[id]} fresh={!!b && b.n > 1 && !(id in planned)} flash={flash === id}
              onChoice={(c) => setPicked((x) => ({ ...x, [id]: c }))} />
          ))}
        </div>
      </section>

      <AnimatePresence>
        <motion.div className="footer-bar" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
          <span className="jb-bar-text">
            <span className="small">{prep ? `${prep} to prepare, ${ids.length - prep} to apply now` : "Apply to all now"}</span>
            {b && b.left > 0 && <span className="hint"><span className="t">Batch {b.n} of {b.of}. Jia offers the next {Math.min(b.size, b.left)} after this.</span></span>}
          </span>
          <Button variant="primary" disabled={pending} loading={saving} loadingLabel={prep ? "Planning your preparation…" : "Getting your applications ready…"}
            onClick={async () => { setSaving(true); await act(() => api.plan(choices)); setSaving(false); }}>
            Continue<Icon name="arrow" />
          </Button>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
