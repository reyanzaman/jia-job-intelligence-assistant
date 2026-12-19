"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api, asState, coursePreview } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { CheckpointResult, Course, CoursePreview, Person, QuizQuestion } from "@/lib/types";
import { CAST, Classroom, castName, type CastNames } from "../graphics/Classroom";
import { FitRing } from "../graphics/FitRing";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { Select, StepLoader, useCycle, Working, type LoadStep } from "../ui/Controls";
import { CountUp } from "../ui/CountUp";
import { Icon, type IconName } from "../ui/Icon";
import { CoursePlayer } from "./CoursePlayer";

/** The real phases of a course build, as a checklist. */
function courseSteps(c: Course, names?: CastNames): LoadStep[] {
  const done = c.status === "succeeded";
  const plan = c.outline ?? [];
  return [
    { label: "Picking the skills to teach", detail: plan.length ? plan.map((o) => o.skill).join(", ") : "From this job's listing and your gaps", state: plan.length ? "done" : "doing" },
    { label: `${castName("maya", names)} writes your modules`, detail: "Module 1 opens here as soon as it is written; the rest keep loading", state: done ? "done" : plan.length ? "doing" : "todo" },
    { label: "A checkpoint after each module", state: done ? "done" : "todo" },
  ];
}

function Checkpoint({ skill, score, onDone }: { skill: string; score?: number; onDone: (before: number) => void }) {
  const { act, notReady, state, refresh } = useJia();
  const [qs, setQs] = useState<QuizQuestion[] | null>(null);
  const [ans, setAns] = useState<Record<number, string>>({});
  const [result, setResult] = useState<{ score: number; feedback?: CheckpointResult["feedback"] } | null>(score != null ? { score } : null);
  const [busy, setBusy] = useState<"" | "quiz" | "grade">("");
  const [err, setErr] = useState("");
  const off = notReady.has("/api/v2/quiz") || notReady.has("/api/v2/checkpoint");
  const uid = useId();
  const writing = useCycle([`Writing questions about ${skill}…`, "Checking each answer key…", "Adding an interview-style question…"], busy === "quiz", 2600);
  const grading = useCycle(["Marking your multiple-choice answers…", "Grading your written answer…", "Writing feedback…"], busy === "grade", 2400);

  const start = async () => {
    setBusy("quiz"); setErr("");
    const r = await act(() => api.quiz(skill), { onError: (m) => setErr(`Couldn't write the quiz. ${m}`) });
    setBusy("");
    if (r) { setQs(r.questions); setAns({}); setResult(null); }
  };
  const submit = async () => {
    if (!qs) return;
    const before = state?.analysis?.summary.avg_now ?? 0;
    setBusy("grade"); setErr("");
    // On failure the quiz and the user's answers stay on screen; only the message changes.
    const r = await act(() => api.checkpoint(skill, qs.map((q, i) => ({ q: q.q, a: ans[i] ?? "" }))),
      { onError: (m) => setErr(`Couldn't grade it. ${m} Your answers are kept.`) });
    setBusy("");
    if (r) {
      setResult({ score: r.result?.score ?? r.course?.checkpoints?.[skill] ?? 0, feedback: r.result?.feedback });
      setQs(null);
      if (!asState(r)) await refresh();
      onDone(before);
    }
  };

  return (
    <article className={`card stack${qs ? " quiz-open" : ""}`} style={{ gap: 12 }}>
      <div className="row spread">
        <h3 className="h4" style={{ fontSize: "var(--t-17)" }}>{skill}</h3>
        {result ? <span className={`pill ${result.score >= 70 ? "have" : "miss"}`}>{result.score >= 70 ? "Proven" : "Keep practising"}</span> : <span className="pill neutral">Checkpoint</span>}
      </div>
      <AnimatePresence mode="wait">
        {result && !qs ? (
          <motion.div key="r" className="row" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", bounce: 0.4, duration: 0.6 }}>
            <FitRing value={result.score / 100} size={72} label={`Checkpoint score ${result.score}`} />
            <div className="stack" style={{ gap: 4, flex: 1, minWidth: 160 }}>
              <b className="h3"><CountUp to={result.score} />/100</b>
              <span className="small">{result.score >= 70 ? "70+ means JIA counts this skill as proven." : "Score 70+ to count it as proven."}</span>
            </div>
            {result.feedback && result.feedback.length > 0 && (
              <ul className="stack" style={{ gap: 4, margin: 0, padding: 0, listStyle: "none", width: "100%" }}>
                {result.feedback.map((f, i) => (
                  <motion.li key={i} className="small" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={stagger(i, 0.08)}
                    style={{ display: "grid", gridTemplateColumns: "20px 1fr", gap: 6 }}>
                    <span style={{ color: f.correct ? "var(--mint-ink)" : "var(--amber-ink)" }}><Icon name={f.correct ? "check" : "alert"} size={14} /></span>
                    <span><b style={{ color: "var(--ink)", fontWeight: 600 }}>{f.q}</b> {f.note}</span>
                  </motion.li>
                ))}
              </ul>
            )}
            {busy === "quiz" ? <Working label={writing} /> : <Button size="sm" onClick={start} disabled={!!busy || off}>Retake</Button>}
          </motion.div>
        ) : qs ? (
          <motion.div key="q" className="stack" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
            {qs.map((q, i) => (
              <div key={i} role="group" aria-labelledby={`${uid}q${i}`} className="quiz-q">
                <p id={`${uid}q${i}`} className="small cs-q">{i + 1}. {q.q}</p>
                {q.kind === "mcq" && q.options?.length ? (
                  <div className="stack" style={{ gap: 6 }}>
                    {q.options.map((o) => <button type="button" key={o} className="opt-btn" aria-pressed={ans[i] === o} onClick={() => setAns((a) => ({ ...a, [i]: o }))}>{o}</button>)}
                  </div>
                ) : (
                  <textarea className="textarea" style={{ minHeight: 80 }} aria-label={`Answer ${i + 1}`} value={ans[i] ?? ""} onChange={(e) => setAns((a) => ({ ...a, [i]: e.target.value }))} />
                )}
              </div>
            ))}
            {busy === "grade" ? <Working label={grading} /> : (
              <Button variant="primary" onClick={submit}>{err ? "Submit again" : "Submit for grading"}</Button>
            )}
          </motion.div>
        ) : off ? (
          <p className="small" key="off">Checkpoint quizzes are coming online.</p>
        ) : (
          <motion.div key="s" className="row spread"><span className="small">Short quiz. 70+ proves it.</span>
            {busy === "quiz" ? <Working label={writing} /> : <Button size="sm" onClick={start}>{err ? "Try again" : "Take checkpoint"}</Button>}</motion.div>
        )}
      </AnimatePresence>
      {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
    </article>
  );
}

const KIT: { icon: IconName; label: string; sub: string }[] = [
  { icon: "image", label: "Illustrated slides", sub: "Whiteboard drawings, worked examples" },
  { icon: "copy", label: "Flashcards", sub: "A quick review before the checkpoint" },
  { icon: "terminal", label: "Practice lab", sub: "A real task, step by step" },
  { icon: "target", label: "Checkpoint", sub: "Score 70+ to prove the skill" },
];
const cap = (x: string) => x ? x[0].toUpperCase() + x.slice(1) : x;

/** Before anything is generated: what the course will teach and who teaches it, on one screen, with a Generate button.
 *  Everything here is computed in code (the preview route); no AI runs until the student presses Generate. */
function CourseIntro({ jobId, setJobId, options, names, people, now, prepared, starting, err, onGenerate, onSkip }: {
  jobId: string; setJobId: (v: string) => void; options: { value: string; label: string }[]; names?: CastNames;
  people?: Partial<Record<string, Person>>; now: number; prepared: number; starting: boolean; err: string;
  onGenerate: () => void; onSkip: () => void;
}) {
  const [pv, setPv] = useState<CoursePreview | null>(null);
  const [pvErr, setPvErr] = useState(false);
  useEffect(() => {
    let on = true; setPv(null); setPvErr(false);
    if (jobId) coursePreview(jobId).then((x) => { if (on) setPv(x); }).catch(() => { if (on) setPvErr(true); });
    return () => { on = false; };
  }, [jobId]);
  const n = pv?.modules.length ?? 0;
  const mins = n * 10 + 4;  // ponytail: ~10 min a module + 4 for the debate; the player shows the exact figure once built
  const face = (id: string) => people?.[id]?.face;
  const seat = (id: string) => CAST.find((c) => c.id === id)!;
  return (
    <section className="ci" aria-labelledby="ci-h">
      <div className="ci-left">
        <span className="eyebrow">Step 5 · Prepare</span>
        <h1 id="ci-h" className="display ci-title">Your course</h1>
        <p className="lead ci-for">{pv ? <>For <b>{pv.job_title}</b>{pv.company && <> at {pv.company}</>}.</> : "\u00a0"}</p>
        {options.length > 1 && (
          <div className="ci-pick"><Select label="Course for job" value={jobId} onChange={setJobId} compact options={options} /></div>
        )}
        <dl className="ci-stats">
          <div><dt><Icon name="layers" size={15} />Modules</dt><dd className="num">{pv ? n : "–"}</dd></div>
          <div><dt><Icon name="clock" size={15} />Time</dt><dd className="num">{pv ? `~${mins}` : "–"}<small> min</small></dd></div>
          <div><dt><Icon name="gauge" size={15} />Track</dt><dd className="ci-word">{pv ? cap(pv.level) : "–"}</dd></div>
          <div><dt><Icon name="chart" size={15} />Avg chance</dt><dd className="num">{now}%{prepared > now && <small className="ci-up"> → {prepared}%</small>}</dd></div>
        </dl>
        <div className="ci-cast">
          <div className="ci-faces" aria-hidden="true">
            {CAST.map((c) => (
              <span key={c.id} className="ci-face" style={{ background: c.color }}>
                {face(c.id) ? <img src={face(c.id)} alt="" /> : (names?.[c.id] || c.name)[0]}
              </span>
            ))}
          </div>
          <p className="small">Taught by <b>{castName("maya", names)}</b>, with classmates {names?.arif || seat("arif").name} and {names?.lin || seat("lin").name}, who ask a question or two along the way.</p>
        </div>
        <div className="ci-go">
          {starting ? <Working label="Sending your gaps to the counsellor…" /> : (
            <Button variant="primary" size="lg" disabled={!jobId || !pv} onClick={onGenerate}><Icon name="sparkle" />{err ? "Try again" : "Generate my course"}</Button>
          )}
          <button type="button" className="ci-skip" onClick={onSkip}>Skip to projects</button>
        </div>
        <p className="tiny ci-note">Module 1 is ready in about a minute; the rest are written while you learn.</p>
        {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
      </div>

      <div className="ci-right card">
        <h2 className="h4">What you&apos;ll learn</h2>
        {pvErr ? <p className="small">Couldn&apos;t load the outline. The course can still be generated.</p> : (
          <ol className="ci-mods">
            {(pv?.modules ?? Array.from({ length: 4 }, () => null)).map((m, i) => (
              <motion.li key={m?.key ?? i} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={stagger(i, 0.06)} className={m ? "" : "ci-skel"}>
                <span className="ci-node num">{i + 1}</span>
                <span className="ci-skill">{m?.skill ?? "\u00a0"}</span>
                {m && <span className={`ci-tag ${m.gap ? "gap" : ""}`}>{m.gap ? "Gap" : "Deepen"}</span>}
                {m && <span className="ci-lvl">{cap(m.level)}</span>}
              </motion.li>
            ))}
          </ol>
        )}
        <h3 className="ci-sub">Every module has</h3>
        <ul className="ci-kit">
          {KIT.map((k) => (
            <li key={k.label}><span className="ci-ic"><Icon name={k.icon} size={18} /></span><b>{k.label}</b><span>{k.sub}</span></li>
          ))}
        </ul>
        <div className="ci-finale"><span className="ci-ic gold"><Icon name="trophy" size={18} /></span>
          <div><b>Closing debate</b><span>Argue a real workplace call with your classmates and get feedback.</span></div></div>
      </div>
    </section>
  );
}

export function Prepare() {
  const { state, act, notReady, go } = useJia();
  const [starting, setStarting] = useState(false);
  const [startErr, setStartErr] = useState("");
  const prepJobs = useMemo(() => Object.entries(state?.plan ?? {}).filter(([, c]) => c === "prepare").map(([id]) => id), [state?.plan]);
  // Every analysed job gets a course: the "prepare" ones first; a student who qualifies everywhere still gets one.
  const courseJobs = useMemo(() => {
    const all = Object.keys(state?.analysis?.decisions ?? {});
    return [...prepJobs.filter((id) => all.includes(id)), ...all.filter((id) => !prepJobs.includes(id))];
  }, [prepJobs, state?.analysis?.decisions]);
  const byId = useMemo(() => Object.fromEntries((state?.jobs ?? []).map((j) => [j.id, j])), [state?.jobs]);
  const [jobId, setJobId] = useState(state?.course?.job_id || courseJobs[0] || "");
  useEffect(() => { if (!jobId && courseJobs[0]) setJobId(courseJobs[0]); }, [jobId, courseJobs]);
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [talker, setTalker] = useState<string | null>(null); // who the slide narration voices
  const [rise, setRise] = useState<{ from: number; to: number } | null>(null);
  const course = state?.course;
  const names = course?.cast;
  const needCast = !names && !!state?.plan;  // always draw real local people (free, no AI), even with nothing to prepare
  // Draw this user's local cast once, so the page shows the people who will teach the course.
  useEffect(() => { if (needCast) void act(() => api.courseCast(), { quiet: true, onError: () => {} }); }, [needCast, act]);
  const live = course?.status === "running" || course?.status === "queued" || course?.status === "succeeded";
  useEffect(() => {
    if (!live || course?.modules?.length) { setSpeaker(null); return; }
    let i = 0;
    const t = setInterval(() => { setSpeaker(CAST[i++ % CAST.length].id); }, 2600);
    return () => clearInterval(t);
  }, [live, course?.modules?.length]);

  const gapSkills = useMemo(() => {
    const out = new Set<string>();
    for (const id of prepJobs) for (const g of state?.analysis?.decisions?.[id]?.gaps ?? []) out.add(g.skill);
    return [...out];
  }, [prepJobs, state?.analysis]);
  const nice = (k: string) => state?.analysis?.radar.find((r) => r.key === k)?.skill ?? k.replace(/\b[a-z]/g, (c) => c.toUpperCase());  // not on the radar: title-case the key

  const off = notReady.has("/api/v2/course");
  const start = async () => {
    setStarting(true); setStartErr("");
    await act(() => api.course(jobId), { onError: (m) => setStartErr(`Couldn't start the course. ${m}`) });
    setStarting(false);
  };

  if (!state) return null;
  const after = (before: number) => { const to = state.analysis?.summary.avg_now ?? before; setRise({ from: before, to }); };
  // After a checkpoint the server rescored; show the new average (state refreshes on the next poll/action).
  const nowAvg = state.analysis?.summary.avg_now ?? 0;
  const jobGaps = (state.analysis?.decisions?.[jobId]?.gaps ?? []).map((g) => g.skill);
  const sameJob = !course?.job_id || course.job_id === jobId; // another job picked in the header: offer its own course
  const building = course?.status === "running" || course?.status === "queued";
  const built = sameJob && !!course?.modules?.length && course.status !== "failed" && course.status !== "idle";
  const options = courseJobs.map((id) => ({ value: id, label: `${byId[id]?.title ?? id} · ${byId[id]?.company ?? ""}${prepJobs.includes(id) ? "" : " · ready to apply"}` }));
  // Nothing generated for this job yet: the one-screen summary with a Generate button (no AI runs until it's pressed).
  if (courseJobs.length && !off && !building && !built) {
    const failed = sameJob && (course?.status === "failed" || (course?.status === "succeeded" && !course.modules?.length));
    return (
      <CourseIntro jobId={jobId} setJobId={setJobId} options={options} names={names} people={course?.people}
        now={nowAvg} prepared={state.analysis?.summary.avg_prepared ?? 0} starting={starting} onGenerate={start} onSkip={() => go("projects")}
        err={startErr || (failed ? (course?.status === "failed" ? `The course couldn't be built: ${course.message || "unknown problem"}.` : "The last course came back empty.") : "")} />
    );
  }

  return (
    <div className="stack-lg">
      <div className="grid-2" style={{ alignItems: "center", gap: 32 }}>
        <div className="stack" style={{ gap: 12 }}>
          <span className="eyebrow">Step 5 · Prepare</span>
          <h1 className="display">Your classroom</h1>
          <p className="lead">This job&apos;s skills, taught by {castName("maya", names)}. Pass each checkpoint to prove it.</p>
        </div>
        <div aria-live="polite">
          <Classroom speaking={talker ?? speaker} names={names} faces={course?.people} />
          {(talker ?? speaker) && <p className="tiny" style={{ textAlign: "center" }}>{castName((talker ?? speaker)!, names)} is speaking</p>}
        </div>
      </div>

      {!courseJobs.length && (
        <div className="soon"><p className="h4">No job analysed yet</p><p className="small">Pick and analyse jobs first.</p>
          <Button onClick={() => go("analysis")}>Go to Analysis<Icon name="arrow" /></Button></div>
      )}

      {courseJobs.length > 0 && (
        <section className="card pad-lg stack" aria-labelledby="course-h">
          <div className="row spread">
            <div className="row tight">
              <h2 id="course-h" className="h4">Course</h2>
              {sameJob && course?.level && <span className={`cs-track ${course.level}`}>{course.level[0].toUpperCase() + course.level.slice(1)} track</span>}
            </div>
            {courseJobs.length > 1 && (
              <div style={{ minWidth: 240, maxWidth: 380 }}>
                <Select label="Course for job" value={jobId} onChange={setJobId} compact disabled={course?.status === "running" || course?.status === "queued"}
                  options={courseJobs.map((id) => ({ value: id, label: `${byId[id]?.title ?? id} · ${byId[id]?.company ?? ""}${prepJobs.includes(id) ? "" : " · ready to apply"}` }))} />
              </div>
            )}
          </div>
          {off ? <ComingOnline what="The classroom" /> : sameJob && course && course.status !== "failed" && course.status !== "idle" && course.modules?.length ? (
            <div className="stack">
              <div className="stack" style={{ gap: 2 }}>
                <p className="small">{course.message}</p>
                {course.notice && <p className="tiny row" style={{ gap: 6 }}><Icon name="info" size={14} /> {course.notice}</p>}
              </div>
              <CoursePlayer key={course.job_id} modules={course.modules} checkpoints={course.checkpoints ?? {}} people={course.people ?? {}}
                names={names} debate={course.debate} onSpeaker={setTalker} onProven={after} onFinish={() => go("projects")}
                pending={course.status === "succeeded" ? [] : (course.outline ?? []).filter((o) => !course.modules!.some((m) => m.key === o.key))}
                level={course.level} jobTitle={course.job_title} company={course.company}
                job={[course.job_title, course.company].filter(Boolean).join(" at ")} courseKey={`${course.job_id}-${course.level ?? ""}`} />
            </div>
          ) : course && (course.status === "running" || course.status === "queued") ? (
            <div className="cs-building">
              <StepLoader title={`Building your ${byId[course.job_id ?? ""]?.company ?? ""} course`.replace("  ", " ")} steps={courseSteps(course, names)}
                note={<span className="small">Module 1 opens in about a minute.</span>} />
            </div>
          ) : (
            <div className="stack">
              {sameJob && (course?.status === "failed" || startErr || (course?.status === "succeeded" && !course.modules?.length)) && (
                <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}>
                  <Icon name="alert" size={14} /> {startErr || (course?.status === "failed" ? `The course couldn't be built: ${course.message || "unknown problem"}.` : "The last course came back empty.")} Press Start to try again.
                </p>
              )}
              <div className="row spread">
                <p className="small">{`${jobGaps.length ? `Modules on ${jobGaps.slice(0, 5).map(nice).join(", ")}` : "You already qualify: modules that take the skills this job values most further"}, each with a checkpoint.`}</p>
                {starting ? <Working label="Sending your gaps to the counsellor…" /> : (
                  <Button variant="primary" size="lg" disabled={!jobId} onClick={start}>
                    <Icon name="play" />{course?.status === "failed" || startErr ? "Try again" : sameJob ? "Start my course" : "Build this job's course"}</Button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {gapSkills.length > 0 && (
        <section className="stack" aria-labelledby="cp-h">
          <div className="row spread">
            <div className="stack" style={{ gap: 2 }}><h2 id="cp-h" className="h3">Skill checkpoints</h2><span className="small">Prove any gap skill.</span></div>
            <span className="small" aria-live="polite">
              Average chance now <b className="num" style={{ color: "var(--ink)" }}>{rise ? <CountUp to={nowAvg} suffix="%" /> : `${nowAvg}%`}</b>
              {(state.analysis?.summary.avg_prepared ?? 0) > nowAvg && <> → <b className="num" style={{ color: "var(--mint-ink)" }}>{state.analysis?.summary.avg_prepared}%</b> prepared</>}
              {rise && nowAvg > rise.from && <motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="pill have" style={{ marginLeft: 8 }}>▲ +{Math.round(nowAvg - rise.from)}</motion.span>}
            </span>
          </div>
          <div className="grid-2">
            {gapSkills.map((k, i) => (
              <motion.div key={k} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={stagger(i, 0.06)}>
                <Checkpoint skill={nice(k)} score={course?.checkpoints?.[k] ?? course?.checkpoints?.[nice(k)]} onDone={after} />
              </motion.div>
            ))}
          </div>
        </section>
      )}

      <div className="row"><Button variant="primary" size="lg" onClick={() => go("projects")}>Next: projects<Icon name="arrow" /></Button></div>
    </div>
  );
}
