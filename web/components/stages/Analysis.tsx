"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { api, verify } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Chance, Choice, Decision, JobCard, Skill, Verified, VerifyQuestion } from "@/lib/types";
import { ChanceDial } from "../graphics/ChanceDial";
import { Radar } from "../graphics/Radar";
import { Button } from "../ui/Button";
import { InfoTip } from "../ui/Controls";
import { Sheet } from "../ui/Sheet";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { firstName, Logo } from "./Jobs";
import { BatchStrip, NextBatch } from "./NextBatch";
import "@/app/styles/jobs.css";

const IMP = { critical: "warn", high: "miss", preferred: "neutral" } as const;
const TIER = ["", "preferred", "high", "critical"];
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
      <p className="small" style={{ textAlign: "center" }}>
        {d.gain > 0 && <>Preparing adds about <b className="num" style={{ color: "var(--mint-ink)" }}>+<CountUp to={d.gain} /> points{times(d.now.chance, d.prepared.chance)}</b> in roughly {d.prep_days} days (Jia&apos;s estimate). </>}
      </p>
      {d.overqualified ? (
        <div className="note-box over" role="note"><Icon name="up" size={16} /><span><b>You look overqualified for this role.</b> Consider applying for more senior positions; Jia can search for them from your brief.</span></div>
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

const VERDICT = { verified: "have", "partly verified": "miss", "not verified": "warn" } as const;
const FILL = { verified: "var(--mint)", "partly verified": "var(--amber)", "not verified": "var(--red)" } as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Answer = number | string | null;

/** Claim vs evidence, drawn: per skill a score bar, the level, and whether the CV's claim held up (all computed in code). */
function Report({ v, skills }: { v: Record<string, Verified>; skills: Skill[] }) {
  const rows = Object.entries(v).sort((a, b) => b[1].score - a[1].score);
  const name = (k: string) => skills.find((s) => s.key === k)?.skill ?? cap(k);
  const ok = rows.filter(([, r]) => r.verdict === "verified").length;
  return (
    <div className="vf-report">
      <p className="small"><b style={{ color: "var(--ink)" }}>{ok} of {rows.length}</b> CV claim{rows.length === 1 ? "" : "s"} verified. Scores weight hard questions 3×, medium 2×, easy 1×.</p>
      <ul className="vf-rows">
        {rows.map(([k, r], i) => (
          <li key={k} aria-label={`${name(k)}: ${r.score} out of 100, ${r.level}, ${r.verdict}`}>
            <div className="vf-head">
              <b>{name(k)}</b>
              <span className="pill neutral" title={r.claimed}>Claimed on CV</span>
              <span className={`pill ${VERDICT[r.verdict]}`}>{cap(r.verdict)}</span>
            </div>
            <div className="bar">
              <span>{cap(r.level)}</span>
              <span className="track"><motion.span className="fill" style={{ background: FILL[r.verdict] }} initial={{ scaleX: 0 }} animate={{ scaleX: r.score / 100 }} transition={stagger(i, 0.06)} /></span>
              <span className="num tiny">{r.score}/100</span>
            </div>
            {r.claimed && <span className="tiny vf-claim">CV: {r.claimed.replace(/^[a-z]+:\s*/i, "")}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** chance.py's own curve (CEILING 0.75, logistic around fit 87, stops cap at 1%), re-run with the "Proof of skills" factor
 * at none vs all of the matched skills shown in real use. Same inputs as the server, so no number is invented. */
const callback = (fit: number, stops: string[]) => (stops.length ? 1 : Math.max(1, Math.round(100 * 0.75 / (1 + Math.exp(-(fit - 87) / 7)))));
function proof(c: Chance) {
  const e = c.factors.find((f) => f.key === "evidence");
  if (!e || c.stops.length) return null;
  const base = c.fit - e.weight * e.score;
  return { none: callback(base, c.stops), all: callback(base + e.weight, c.stops), now: c.chance, weight: e.weight };
}

/** What proof is worth, per job: a dumbbell from "nothing proven" to "everything proven", with today's chance marked. */
function ProofChart({ decisions, byId }: { decisions: Record<string, Decision>; byId: Record<string, JobCard> }) {
  const rows = Object.entries(decisions).flatMap(([id, d]) => { const p = proof(d.now); return p ? [{ id, job: byId[id], ...p }] : []; })
    .sort((x, y) => (y.all - y.none) - (x.all - x.none));
  if (!rows.length) return null;
  const avg = (k: "none" | "all") => Math.round(rows.reduce((n, r) => n + r[k], 0) / rows.length);
  const max = Math.max(10, ...rows.map((r) => r.all)) * 1.1;
  const x = (v: number) => `${(v / max) * 100}%`;
  const shown = rows.slice(0, 6);
  return (
    <figure className="pf" aria-labelledby="pf-h">
      <figcaption id="pf-h" className="pf-head">
        <span className="pf-t"><Icon name="gauge" size={16} />Unproven vs proven skills</span>
        <span className="pf-big" aria-label={`Average callback chance ${avg("none")}% with no skill proven, ${avg("all")}% with all proven`}>
          <b className="num" style={{ color: "var(--red-ink)" }}><CountUp to={avg("none")} suffix="%" /></b>
          <Icon name="arrow" size={18} />
          <b className="num" style={{ color: "var(--mint-ink)" }}><CountUp to={avg("all")} suffix="%" /></b>
        </span>
      </figcaption>
      <ul className="pf-rows">
        {shown.map((r, i) => (
          <li key={r.id} aria-label={`${r.job?.title ?? "Job"}: ${r.none}% unproven, ${r.all}% proven, ${r.now}% now`}>
            <span className="lbl" title={`${r.job?.title ?? ""} · ${r.job?.company ?? ""}`}>{r.job?.company || r.job?.title || "Job"}</span>
            <span className="pf-track" aria-hidden>
              <motion.i className="pf-span" style={{ left: x(r.none) }} initial={{ width: "0%" }} animate={{ width: x(r.all - r.none) }} transition={stagger(i, 0.06)} />
              <i className="pf-dot bad" style={{ left: x(r.none) }} />
              <motion.i className="pf-dot good" initial={{ left: x(r.none) }} animate={{ left: x(r.all) }} transition={stagger(i, 0.06)} />
              <i className="pf-now" style={{ left: x(r.now) }} />
            </span>
            <span className="num tiny"><b style={{ color: "var(--red-ink)" }}>{r.none}</b> → <b style={{ color: "var(--mint-ink)" }}>{r.all}%</b></span>
          </li>
        ))}
      </ul>
      <div className="pf-key tiny" aria-hidden>
        <span><i className="pf-dot bad" />Nothing proven</span><span><i className="pf-dot good" />All proven</span><span><i className="pf-now" />You now</span>
        {rows.length > shown.length && <span>+{rows.length - shown.length} more jobs</span>}
      </div>
      <p className="tiny" style={{ margin: 0 }}>Proof of skills is {rows[0].weight} of 100 points in Jia&apos;s chance model. Computed in code from each job&apos;s own factors; a guide, not a promise.</p>
    </figure>
  );
}

/** Optional skill check: Jia writes the questions, the server keeps the keys and grades in code. */
function SkillCheck({ skills, decisions, byId }: { skills: Skill[]; decisions: Record<string, Decision>; byId: Record<string, JobCard> }) {
  const { act } = useJia();
  const [verified, setVerified] = useState<Record<string, Verified>>({});
  const [skipped, setSkipped] = useState(() => typeof window !== "undefined" && sessionStorage.getItem("jia-verify-skip") === "1");
  const [qs, setQs] = useState<VerifyQuestion[]>([]);
  const [ans, setAns] = useState<Answer[]>([]);
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState<"" | "start" | "grade">("");
  const [err, setErr] = useState("");
  useEffect(() => {
    verify.get().then((r) => { setVerified(r.verified); if (r.questions.length) { setQs(r.questions); setAns(r.questions.map(() => null)); } }).catch(() => {});
  }, []);
  const has = Object.keys(verified).length > 0;
  const collapsed = skipped && !has && !qs.length;

  const start = async () => {
    setErr(""); setBusy("start");
    const r = await act(() => verify.start(), { quiet: true, onError: setErr });
    setBusy("");
    if (!r) return;
    setQs(r.questions); setAns(r.questions.map(() => null)); setI(0); setDone(false); setOpen(true);
  };
  const submit = async () => {
    setErr(""); setBusy("grade");
    const r = await act(() => verify.submit(ans), { quiet: true, onError: setErr });
    setBusy("");
    if (!r) return;
    setVerified(r.verified); setQs([]); setDone(true);
  };
  const skip = () => { setSkipped(true); try { sessionStorage.setItem("jia-verify-skip", "1"); } catch { /* storage blocked: skipped for this view only */ } };
  const q = qs[i];
  const a = ans[i];
  const answered = q ? (q.kind === "mcq" ? typeof a === "number" : String(a ?? "").trim().length > 0) : false;
  const set = (v: Answer) => setAns((x) => x.map((y, n) => (n === i ? v : y)));
  const last = i === qs.length - 1;

  return (
    <section className={`card vf-card vf-hero${collapsed ? " collapsed" : ""}`} aria-labelledby="vf-h">
      <div className="vf-main">
      <div className="row spread">
        <h2 id="vf-h" className="card-title" style={{ margin: 0 }}>
          <Icon name="check" size={18} />{has ? "Your skill check" : "Check my skills"}
          {!has && !collapsed && <span className="pill brand">Recommended · ~3 min</span>}
          {collapsed && <span className="bf-tag" style={{ marginLeft: 0 }}>skipped</span>}
        </h2>
        <div className="row tight">
          {qs.length > 0 ? <Button variant="primary" onClick={() => { setDone(false); setOpen(true); }}>Resume the check<Icon name="arrow" /></Button>
            : <Button variant={has ? "default" : "primary"} onClick={start} loading={busy === "start"} loadingLabel="Jia is writing your questions…">{has ? "Check again" : "Check my skills"}</Button>}
          {!has && !qs.length && !collapsed && <Button variant="ghost" onClick={skip} disabled={!!busy}>Skip</Button>}
        </div>
      </div>
      {has ? <Report v={verified} skills={skills} />
        : <p className="small">{collapsed ? "Skipped for now. Skills you only list on a CV count for less than skills you can show; the chart shows what that costs."
          : "Employers test what a CV claims. About 4 questions on each of up to 5 skills from your CV, picked for your chosen jobs, show which claims hold up and your level, so you know what to prove before you apply. Every answer is graded in code."}</p>}
      {err && !open && <p className="err field-err" role="alert"><Icon name="alert" size={14} />{err}</p>}
      </div>
      <ProofChart decisions={decisions} byId={byId} />

      <Sheet open={open} onClose={() => setOpen(false)} title={done ? "Your skill check" : "Skill check"}>
        {done ? (
          <div className="stack">
            <Report v={verified} skills={skills} />
            <Button variant="primary" onClick={() => setOpen(false)}>Done</Button>
          </div>
        ) : q ? (
          <div className="vf-quiz">
            <div className="vf-meta small">
              <span>Question <b className="num">{i + 1}</b> of {qs.length} · {q.name}</span>
              <span className={`pill ${q.difficulty === "hard" ? "warn" : q.difficulty === "medium" ? "miss" : "neutral"}`}>{cap(q.difficulty)}</span>
            </div>
            <div className="cx-progress" role="progressbar" aria-label="Skill check progress" aria-valuemin={0} aria-valuemax={qs.length} aria-valuenow={i + 1} style={{ width: "100%" }}>
              <motion.i initial={false} animate={{ width: `${((i + 1) / qs.length) * 100}%` }} transition={spring} />
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={i} className="vf-q" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
                <p className="vf-text" id="vf-q">{q.q}</p>
                {q.kind === "mcq" ? (
                  <div className="vf-opts" role="group" aria-labelledby="vf-q">
                    {(q.options ?? []).map((o, n) => (
                      <button key={n} type="button" className="opt-btn" aria-pressed={a === n} onClick={() => set(n)}>
                        <span className="vf-letter" aria-hidden>{"ABCD"[n]}</span>{o}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="field">
                    <label htmlFor="vf-short" className="label">Your answer, in a few sentences</label>
                    <textarea id="vf-short" className="textarea" rows={4} maxLength={2000} value={String(a ?? "")} onChange={(e) => set(e.target.value)}
                      placeholder="Say what you would do and why, naming the tools or terms you'd use." />
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
            {err && <p className="err field-err" role="alert"><Icon name="alert" size={14} />{err}</p>}
            <div className="row spread">
              <Button variant="ghost" onClick={() => setI(i - 1)} disabled={i === 0 || !!busy}><Icon name="back" />Back</Button>
              {last ? <Button variant="primary" onClick={submit} loading={busy === "grade"} loadingLabel="Grading…">See my results<Icon name="arrow" /></Button>
                : <Button variant={answered ? "primary" : "default"} onClick={() => setI(i + 1)}>{answered ? "Next" : "I don't know"}<Icon name="arrow" /></Button>}
            </div>
          </div>
        ) : null}
      </Sheet>
    </section>
  );
}

export function AnalysisStage() {
  const { state, act, pending } = useJia();
  const a = state?.analysis;
  // Only the student's own picks live here; the rest come from the saved plan, then Jia's suggestion. A new batch merges in.
  const [picked, setPicked] = useState<Record<string, Choice>>({});
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const reduce = useReducedMotion();
  if (!state || !a) {
    return <div className="soon"><p className="h4">No analysis yet</p><p className="small">Pick some jobs on the board first.</p></div>;
  }
  const byId = Object.fromEntries(state.jobs.map((j) => [j.id, j]));
  const gaps = a.radar.filter((r) => r.need - r.you > 0.05);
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
        <span className="eyebrow">Step 3 · Analysis</span>
        <h1 className="display">Where you stand{firstName(state.profile.name) ? `, ${firstName(state.profile.name)}` : ""}</h1>
        <p className="lead" style={{ maxWidth: 680 }}>Your skills and evidence against {a.summary.jobs} job{a.summary.jobs === 1 ? "" : "s"}. Chances are Jia&apos;s <b>estimate of an interview callback</b>, computed in code. A guide, not a promise.</p>
      </header>
      {b && b.of > 1 && (b.unplanned > 0 || !b.left ? <BatchStrip b={b} /> : <NextBatch inline />)}

      <div className="kpis">
        <div className="kpi"><b><CountUp to={a.summary.avg_now} suffix="%" /></b><span>Average chance now</span></div>
        <div className="kpi"><b style={{ color: "var(--mint-ink)" }}><CountUp to={a.summary.avg_prepared} suffix="%" /></b><span>After preparing</span>
          {lift >= 0.5 && <span className="pill have num jump">▲ +{Math.round(lift)} pts{times(a.summary.avg_now, a.summary.avg_prepared)}</span>}</div>
        <div className="kpi"><b><CountUp to={a.summary.gaps} /></b><span>Missing skills</span></div>
        <div className="kpi"><b><CountUp to={a.summary.prep_days} /></b><span>Days to prepare, per job (Jia&apos;s estimate)</span></div>
      </div>
      <SkillCheck skills={state.profile.skills} decisions={a.decisions} byId={byId} />

      <div className="an-top">
        <section className="card" aria-labelledby="radar-h">
          <h2 id="radar-h" className="card-title">Skill radar</h2>
          <div style={{ display: "grid", placeItems: "center" }}><Radar data={a.radar} /></div>
          <div className="row small" style={{ justifyContent: "center" }}>
            <span className="row tight"><i className="key you" />You
              <InfoTip label="What moves “You”">Your level comes from evidence, computed in code: listed on a CV or typed ≈ 35–45%, used in a described role or project ≈ 55–60%, a public GitHub project ≈ 70%, a passed Jia checkpoint ≈ 80%, plus up to 10% for months of experience. Only strong proof reaches what a job needs.</InfoTip></span>
            <span className="row tight"><i className="key need" />Jobs need
              <InfoTip label="What sets “Jobs need”">How important the skill is in the listings you picked (critical, high or preferred), scaled by how many of them ask for it.</InfoTip></span>
          </div>
        </section>
        <section className="card" aria-labelledby="gap-h">
          <h2 id="gap-h" className="card-title">Gaps to close</h2>
          {gaps.length ? (
            <div className="bars">
              {gaps.map((g, i) => (
                <div className="bar" key={g.skill} aria-label={`${g.skill}: jobs need ${Math.round(g.need * 100)}%, you ${Math.round(g.you * 100)}% (${g.basis ?? "evidence"})`} title={g.basis}>
                  <span style={{ fontWeight: 600 }}>{g.skill}</span>
                  <span className="track">
                    <motion.span className="fill" style={{ background: "color-mix(in srgb, var(--amber) 65%, transparent)" }} initial={{ scaleX: 0 }} animate={{ scaleX: g.need }} transition={stagger(i, 0.06)} />
                    <motion.span className="fill" style={{ background: "var(--brand)" }} initial={{ scaleX: 0 }} animate={{ scaleX: g.you }} transition={{ ...stagger(i, 0.06), delay: 0.3 + i * 0.06 }} />
                  </span>
                  <span className="tiny">{TIER[g.tier ?? 0] || `${Math.round(g.need * 100)}%`}{g.asked ? ` · ${g.asked} of ${a.summary.jobs} jobs` : ""}</span>
                </div>
              ))}
            </div>
          ) : <p className="small">Your evidence covers what these jobs ask for. A public project for your top skill would still make it stronger.</p>}
        </section>
      </div>
      <section className="card an-strengths" aria-labelledby="str-h">
        <h2 id="str-h" className="card-title">Strengths</h2>
        {a.strengths.length ? <ul>{a.strengths.map((s) => <li key={s} className="small" style={{ color: "var(--ink-2)" }}>{s}</li>)}</ul>
          : <p className="small">Nothing proven yet. A project or two will change that.</p>}
        <hr className="divider" />
        <p className="small"><b style={{ color: "var(--ink)" }}>Experience:</b> {Math.round(a.experience.months)} months{a.experience.entries != null ? ` across ${a.experience.entries} role${a.experience.entries === 1 ? "" : "s"} on your CV` : ""}.</p>
      </section>

      <section className="stack" aria-labelledby="dec-h">
        <div className="row spread">
          <h2 id="dec-h" className="h3">Apply now, or prepare first?</h2>
          <div className="plan-actions" role="group" aria-label="Choose for every job">
            <Button size="sm" variant={every("rec") ? "primary" : "default"} aria-pressed={every("rec")} onClick={selectRecommended}
              title="Apply now where your chance is above 50%; prepare first for every other job">
              <Icon name="wand" />Select recommended
            </Button>
            <Button size="sm" variant={every("prepare") && !every("rec") ? "primary" : "default"} aria-pressed={every("prepare")} onClick={() => allAs("prepare")}>Prepare for all</Button>
            <Button size="sm" variant={every("apply") && !every("rec") ? "primary" : "default"} aria-pressed={every("apply")} onClick={() => allAs("apply")}>Apply to all</Button>
          </div>
        </div>
        <p className="small">Jia suggests preparing when a high or critical skill is missing, your chance now is under 25%, and preparing adds 5+ points. Days are Jia&apos;s estimate: about a week of evenings per skill, for up to 3 skills. When you apply, send about 3 at a time, each one tailored.</p>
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
