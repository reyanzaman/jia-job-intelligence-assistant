"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { verify } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Chance, Decision, JobCard, Skill, Verified, VerifyQuestion } from "@/lib/types";
import { Radar } from "../graphics/Radar";
import { Button } from "../ui/Button";
import { InfoTip } from "../ui/Controls";
import { Sheet } from "../ui/Sheet";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";
import { firstName } from "./Jobs";
import "@/app/styles/jobs.css";

const TIER = ["", "preferred", "high", "critical"];

const VERDICT = { verified: "have", "partly verified": "miss", "not verified": "warn" } as const;
const FILL = { verified: "var(--mint)", "partly verified": "var(--amber)", "not verified": "var(--red)" } as const;
/** On screen a failed claim reads "Unqualified"; the server's verdict values stay as they are. */
const SAY = { verified: "Verified", "partly verified": "Partly verified", "not verified": "Unqualified" } as const;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Answer = number | string | null;

/** Display names of the skills the check showed the student has (verified or partly), strongest first. */
function strongSkills(v: Record<string, Verified>, skills: Skill[]): string[] {
  return Object.entries(v).filter(([, r]) => r.verdict !== "not verified").sort((a, b) => b[1].score - a[1].score)
    .map(([k]) => skills.find((s) => s.key === k)?.skill ?? cap(k));
}
/** Picked jobs that use the proven skills: most proven skills first, then today's chance. Counted in code from each job's matched skills. */
function jobsForStrong(strong: string[], decisions: Record<string, Decision>, byId: Record<string, JobCard>) {
  const want = new Set(strong.map((s) => s.toLowerCase()));
  return Object.keys(decisions).map((id) => byId[id]).filter(Boolean)
    .map((j) => ({ j, n: j.have.filter((h) => want.has(h.toLowerCase())).length }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n || b.j.chance - a.j.chance);
}

/** Claim vs evidence, drawn: per skill a score bar, the level, and whether the CV's claim held up (all computed in code). */
function Report({ v, skills, decisions, byId }: { v: Record<string, Verified>; skills: Skill[]; decisions: Record<string, Decision>; byId: Record<string, JobCard> }) {
  const rows = Object.entries(v).sort((a, b) => b[1].score - a[1].score);
  const name = (k: string) => skills.find((s) => s.key === k)?.skill ?? cap(k);
  const ok = rows.filter(([, r]) => r.verdict === "verified").length;
  const unq = rows.some(([, r]) => r.verdict === "not verified");
  const strong = strongSkills(v, skills);
  const best = unq ? jobsForStrong(strong, decisions, byId).slice(0, 3) : [];
  return (
    <div className="vf-report">
      <p className="small"><b style={{ color: "var(--ink)" }}>{ok} of {rows.length}</b> CV claim{rows.length === 1 ? "" : "s"} verified{" "}
        <InfoTip label="How scores work">Scores weight hard questions 3×, medium 2×, easy 1×. Below 40 is unqualified.</InfoTip></p>
      {unq && (
        <div className="vf-focus" role="note">
          <Icon name="target" size={16} />
          {best.length ? (
            <div className="stack" style={{ gap: 6 }}>
              <b className="small" style={{ color: "var(--ink)" }}>Lead with {strong.slice(0, 2).join(" and ")}</b>
              <ul className="vf-focus-jobs">
                {best.map(({ j, n }) => (
                  <li key={j.id}><span className="vf-fj-t">{j.title}</span><span className="tiny">{j.company} · uses {n} proven skill{n === 1 ? "" : "s"}</span></li>
                ))}
              </ul>
            </div>
          ) : <span className="small">{strong.length ? `Lead with ${strong.slice(0, 2).join(" and ")}.` : "Nothing passed yet."} Prepare the rest, then check again.</span>}
        </div>
      )}
      <ul className="vf-rows">
        {rows.map(([k, r], i) => (
          <li key={k} aria-label={`${name(k)}: ${r.score} out of 100, ${r.level}, ${SAY[r.verdict]}`}>
            <div className="vf-head">
              <b>{name(k)}</b>
              <span className="pill neutral" title={r.claimed}>Claimed on CV</span>
              <span className={`pill ${VERDICT[r.verdict]}`}>{SAY[r.verdict]}</span>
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

/** What proving your skills does, per job: today's chance as a bar, and the extra it gains if every matched skill is proven.
 * After a skill check, jobs that use the skills the student proved come first and carry a check mark. */
function ProofChart({ decisions, byId, strong }: { decisions: Record<string, Decision>; byId: Record<string, JobCard>; strong: string[] }) {
  const want = new Set(strong.map((s) => s.toLowerCase()));
  const uses = (j?: JobCard) => (j ? j.have.filter((h) => want.has(h.toLowerCase())).length : 0);
  const rows = Object.entries(decisions).flatMap(([id, d]) => { const p = proof(d.now); return p ? [{ id, job: byId[id], n: uses(byId[id]), ...p }] : []; })
    .sort((x, y) => y.n - x.n || (y.all - y.now) - (x.all - x.now));
  if (!rows.length) return null;
  const avg = (k: "now" | "all") => Math.round(rows.reduce((n, r) => n + r[k], 0) / rows.length);
  const max = Math.max(10, ...rows.map((r) => r.all));
  const pct = (v: number) => `${(v / max) * 100}%`;
  const shown = rows.slice(0, 5);
  if (rows.every((r) => r.all - r.now < 1)) return (  // nothing to gain: say so in one line instead of "25% → 25%"
    <figure className="pf" aria-labelledby="pf-h">
      <figcaption id="pf-h" className="pf-head"><span className="pf-t"><Icon name="gauge" size={16} />If you prove your skills</span></figcaption>
      <p className="small" style={{ margin: 0 }}>Your proof already counts in full for these jobs. To raise your chances, close the gaps below instead.</p>
    </figure>
  );
  return (
    <figure className="pf" aria-labelledby="pf-h">
      <figcaption id="pf-h" className="pf-head">
        <span className="pf-t"><Icon name="gauge" size={16} />If you prove your skills
          <InfoTip label="About this chart">Your chance of hearing back from each job, today and with every matched skill proven (a skill check, a checkpoint or a public project). Proof is {rows[0].weight} of 100 points in JIA&apos;s chance model, computed in code. A guide, not a promise.</InfoTip></span>
        <span className="pf-big" aria-label={`Average chance ${avg("now")}% today, ${avg("all")}% with your skills proven`}>
          <b className="num" style={{ color: "var(--ink-2)" }}><CountUp to={avg("now")} suffix="%" /></b>
          <Icon name="arrow" size={18} />
          <b className="num" style={{ color: "var(--mint-ink)" }}><CountUp to={avg("all")} suffix="%" /></b>
        </span>
      </figcaption>
      <ul className="pf-rows">
        {shown.map((r, i) => (
          <li key={r.id} className={r.n ? "fits" : undefined}
            aria-label={`${r.job?.title ?? "Job"} at ${r.job?.company ?? "unknown"}: ${r.now}% today, ${r.all}% proven${r.n ? `, uses ${r.n} skill${r.n === 1 ? "" : "s"} you proved` : ""}`}>
            <span className="pf-job">
              <b>{r.n > 0 && <Icon name="check" size={13} />}{r.job?.title || "Job"}</b>
              {r.job?.company && <span className="tiny">{r.job.company}</span>}
            </span>
            <span className="pf-bar" aria-hidden>
              <motion.i className="pf-gain" initial={{ width: 0 }} animate={{ width: pct(r.all) }} transition={stagger(i, 0.06)} />
              <motion.i className="pf-today" initial={{ width: 0 }} animate={{ width: pct(r.now) }} transition={stagger(i, 0.06)} />
            </span>
            <span className="num tiny pf-nums">{r.now}% → <b>{r.all}%</b></span>
          </li>
        ))}
      </ul>
      <div className="pf-key tiny" aria-hidden>
        <span><i className="pf-sw today" />Today</span><span><i className="pf-sw gain" />If proven</span>
        {strong.length > 0 && <span><Icon name="check" size={12} />Uses what you proved</span>}
        {rows.length > shown.length && <span>+{rows.length - shown.length} more</span>}
      </div>
    </figure>
  );
}

/** Optional skill check: JIA writes the questions, the server keeps the keys and grades in code. */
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
            : <Button variant={has ? "default" : "primary"} onClick={start} loading={busy === "start"} loadingLabel="JIA is writing your questions…">{has ? "Check again" : "Check my skills"}</Button>}
          {!has && !qs.length && !collapsed && <Button variant="ghost" onClick={skip} disabled={!!busy}>Skip</Button>}
        </div>
      </div>
      {has ? <Report v={verified} skills={skills} decisions={decisions} byId={byId} />
        : <p className="small">{collapsed ? "Skipped. Unproven skills count for less." : "See which CV claims hold up before employers test them."}{" "}
          <InfoTip label="About the skill check">Employers test what a CV claims. About 4 questions on each of up to 5 skills from your CV, picked for your chosen jobs, show which claims hold up and your level. Skills you only list count for less than skills you can show. Every answer is graded in code.</InfoTip></p>}
      {err && !open && <p className="err field-err" role="alert"><Icon name="alert" size={14} />{err}</p>}
      </div>
      <ProofChart decisions={decisions} byId={byId} strong={strongSkills(verified, skills)} />

      <Sheet open={open} onClose={() => setOpen(false)} title={done ? "Your skill check" : "Skill check"}>
        {done ? (
          <div className="stack">
            <Report v={verified} skills={skills} decisions={decisions} byId={byId} />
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
  const { state, go } = useJia();
  const a = state?.analysis;
  if (!state || !a) {
    return <div className="soon"><p className="h4">No analysis yet</p><p className="small">Pick some jobs on the board first.</p></div>;
  }
  const byId = Object.fromEntries(state.jobs.map((j) => [j.id, j]));
  const gaps = a.radar.filter((r) => r.need - r.you > 0.05);
  return (
    <div className="stack-lg">
      <header className="stack" style={{ gap: 12 }}>
        <span className="eyebrow">Step 3 · Skills</span>
        <h1 className="display">Where you stand{firstName(state.profile.name) ? `, ${firstName(state.profile.name)}` : ""}</h1>
        <p className="lead" style={{ maxWidth: 680 }}>Your skills against {a.summary.jobs} job{a.summary.jobs === 1 ? "" : "s"}.</p>
      </header>

      <SkillCheck skills={state.profile.skills} decisions={a.decisions} byId={byId} />

      <div className="an-top">
        <section className="card" aria-labelledby="radar-h">
          <h2 id="radar-h" className="card-title">Skill radar</h2>
          <div style={{ display: "grid", placeItems: "center" }}><Radar data={a.radar} /></div>
          <div className="row small" style={{ justifyContent: "center" }}>
            <span className="row tight"><i className="key you" />You
              <InfoTip label="What moves “You”">Your level comes from evidence, computed in code: listed on a CV or typed ≈ 35–45%, used in a described role or project ≈ 55–60%, a public GitHub project ≈ 70%, a passed JIA checkpoint ≈ 80%, plus up to 10% for months of experience. Only strong proof reaches what a job needs.</InfoTip></span>
            <span className="row tight"><i className="key need" />Jobs need
              <InfoTip label="What sets “Jobs need”">How important the skill is in the listings you picked (critical, high or preferred), scaled by how many of them ask for it.</InfoTip></span>
          </div>
        </section>
        <section className="card" aria-labelledby="gap-h">
          <h2 id="gap-h" className="card-title">Gaps to close <span className="pill neutral num" aria-label={`${a.summary.gaps} missing skills`}><CountUp to={a.summary.gaps} /></span></h2>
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
          ) : <p className="small">No gaps. A public project would still help.</p>}
        </section>
      </div>
      <section className="card an-strengths" aria-labelledby="str-h">
        <h2 id="str-h" className="card-title">Strengths</h2>
        {a.strengths.length ? <ul>{a.strengths.map((s) => <li key={s} className="small" style={{ color: "var(--ink-2)" }}>{s}</li>)}</ul>
          : <p className="small">Nothing proven yet.</p>}
        <hr className="divider" />
        <p className="small"><b style={{ color: "var(--ink)" }}>Experience:</b> {Math.round(a.experience.months)} months{a.experience.entries != null ? ` across ${a.experience.entries} role${a.experience.entries === 1 ? "" : "s"} on your CV` : ""}.</p>
      </section>

      <AnimatePresence>
        <motion.div className="footer-bar" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
          <span className="jb-bar-text"><span className="small">Next: apply now or prepare first</span></span>
          <Button variant="primary" onClick={() => go("decide")}>Continue<Icon name="arrow" /></Button>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
