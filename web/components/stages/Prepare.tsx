"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, asState } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { usePip } from "@/lib/store";
import type { CheckpointResult, Course, QuizQuestion } from "@/lib/types";
import { CAST, Classroom, castName, type CastNames } from "../graphics/Classroom";
import { FitRing } from "../graphics/FitRing";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { Select, StepLoader, useCycle, Working, type LoadStep } from "../ui/Controls";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";
import { CoursePlayer } from "./CoursePlayer";

/** The real phases of a course build, as a checklist (OpenMAIC: connect → outline → scenes; fallback: slides). */
function courseSteps(c: Course, names?: CastNames): LoadStep[] {
  const done = c.status === "succeeded";
  return [
    { label: "Picking the skills to teach", detail: "From this job's listing and your gaps", state: "done" },
    { label: `${castName("maya", names)} writes your modules`, detail: "Slides, diagrams and examples", state: done ? "done" : "doing" },
    { label: "A checkpoint after each module", state: done ? "done" : "todo" },
  ];
}

function Checkpoint({ skill, score, onDone }: { skill: string; score?: number; onDone: (before: number) => void }) {
  const { act, notReady, state, refresh } = usePip();
  const [qs, setQs] = useState<QuizQuestion[] | null>(null);
  const [ans, setAns] = useState<Record<number, string>>({});
  const [result, setResult] = useState<{ score: number; feedback?: CheckpointResult["feedback"] } | null>(score != null ? { score } : null);
  const [busy, setBusy] = useState<"" | "quiz" | "grade">("");
  const [err, setErr] = useState("");
  const off = notReady.has("/api/v2/quiz") || notReady.has("/api/v2/checkpoint");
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
              <span className="small">{result.score >= 70 ? "70+ means Pip counts this skill as proven." : "Score 70+ to count it as proven."}</span>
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
              <fieldset key={i} className="quiz-q" style={{ margin: 0 }}>
                <legend className="small" style={{ fontWeight: 650, color: "var(--ink)", padding: 0, marginBottom: 6 }}>{i + 1}. {q.q}</legend>
                {q.kind === "mcq" && q.options?.length ? (
                  <div className="stack" style={{ gap: 6 }}>
                    {q.options.map((o) => <button type="button" key={o} className="opt-btn" aria-pressed={ans[i] === o} onClick={() => setAns((a) => ({ ...a, [i]: o }))}>{o}</button>)}
                  </div>
                ) : (
                  <textarea className="textarea" style={{ minHeight: 80 }} aria-label={`Answer ${i + 1}`} value={ans[i] ?? ""} onChange={(e) => setAns((a) => ({ ...a, [i]: e.target.value }))} />
                )}
              </fieldset>
            ))}
            {busy === "grade" ? <Working label={grading} /> : (
              <Button variant="primary" onClick={submit}>{err ? "Submit again" : "Submit for grading"}</Button>
            )}
          </motion.div>
        ) : off ? (
          <p className="small" key="off">Checkpoint quizzes are coming online.</p>
        ) : (
          <motion.div key="s" className="row spread"><span className="small">A short AI-graded quiz. 70+ proves the skill.</span>
            {busy === "quiz" ? <Working label={writing} /> : <Button size="sm" onClick={start}>{err ? "Try again" : "Take checkpoint"}</Button>}</motion.div>
        )}
      </AnimatePresence>
      {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
    </article>
  );
}

export function Prepare() {
  const { state, act, notReady, go } = usePip();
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
  const isLocal = typeof window !== "undefined" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname);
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
  // Always offer a built course: with none yet, build one for this job as soon as the page opens (once per job, never
  // after a failure, so a broken AI key can't loop).
  const autoFor = useRef("");
  const fresh = !course?.job_id && (course?.status ?? "idle") === "idle";
  useEffect(() => {
    if (off || !fresh || !jobId || autoFor.current === jobId) return;
    autoFor.current = jobId;
    void start();
  }, [off, fresh, jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!state) return null;
  const after = (before: number) => { const to = state.analysis?.summary.avg_now ?? before; setRise({ from: before, to }); };
  // After a checkpoint the server rescored; show the new average (state refreshes on the next poll/action).
  const nowAvg = state.analysis?.summary.avg_now ?? 0;
  const jobGaps = (state.analysis?.decisions?.[jobId]?.gaps ?? []).map((g) => g.skill);
  const sameJob = !course?.job_id || course.job_id === jobId; // another job picked in the header: offer its own course

  return (
    <div className="stack-lg">
      <div className="grid-2" style={{ alignItems: "center", gap: 32 }}>
        <div className="stack" style={{ gap: 12 }}>
          <span className="eyebrow">Step 4 · Prepare</span>
          <h1 className="display">Your classroom</h1>
          <p className="lead">A course on this job&apos;s skills, pitched at your level and taught by {castName("maya", names)}. Pass the checkpoint after each module to prove the skill and lift your chances.</p>
        </div>
        <div aria-live="polite">
          <Classroom speaking={talker ?? speaker} names={names} faces={course?.people} />
          {(talker ?? speaker) && <p className="tiny" style={{ textAlign: "center" }}>{castName((talker ?? speaker)!, names)} is speaking</p>}
        </div>
      </div>

      {!courseJobs.length && (
        <div className="soon"><p className="h4">No job analysed yet</p><p className="small">Pick jobs and run the analysis first; Pip then builds a course for them.</p>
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
          {off ? <ComingOnline what="The classroom" /> : sameJob && course?.status === "succeeded" && course.modules?.length ? (
            <div className="stack">
              <div className="stack" style={{ gap: 2 }}>
                <p className="small">{course.message}</p>
                {course.notice && <p className="tiny row" style={{ gap: 6 }}><Icon name="info" size={14} /> {course.notice}</p>}
              </div>
              <CoursePlayer key={course.job_id} modules={course.modules} checkpoints={course.checkpoints ?? {}} counsellor={course.people?.maya}
                counsellorName={castName("maya", names)} onSpeaker={setTalker} onProven={after} onFinish={() => go("projects")}
                level={course.level} job={[course.job_title, course.company].filter(Boolean).join(" at ")} courseKey={`${course.job_id}-${course.level ?? ""}`} />
              <DeepDive deep={course.deep} isLocal={isLocal} onStart={(demo) => act(() => api.courseDeep(course.job_id ?? jobId, demo))} />
            </div>
          ) : course && (course.status === "running" || course.status === "queued") ? (
            <StepLoader title={`Building your ${byId[course.job_id ?? ""]?.company ?? ""} course`.replace("  ", " ")} steps={courseSteps(course, names)}
              note={<span className="small">Usually under a minute. You can take the checkpoints below meanwhile.</span>} />
          ) : (
            <div className="stack">
              {sameJob && (course?.status === "failed" || startErr || (course?.status === "succeeded" && !course.modules?.length)) && (
                <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}>
                  <Icon name="alert" size={14} /> {startErr || (course?.status === "failed" ? `The course couldn't be built: ${course.message || "unknown problem"}.` : "The last course came back empty.")} Press Start to try again.
                </p>
              )}
              <div className="row spread">
                <p className="small" style={{ maxWidth: 520 }}>{`${jobGaps.length ? `Modules on ${jobGaps.slice(0, 5).map(nice).join(", ")}` : "You already qualify: modules that take the skills this job values most further"}, each with a checkpoint.`}</p>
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
            <div className="stack" style={{ gap: 2 }}><h2 id="cp-h" className="h3">Skill checkpoints</h2><span className="small">Prove any gap skill, with or without the course.</span></div>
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


/** Optional: a longer interactive class built by the open-source OpenMAIC engine, beside Pip's own course. */
function DeepDive({ deep, isLocal, onStart }: { deep?: Course["deep"]; isLocal: boolean; onStart: (demo: boolean) => unknown }) {
  const [asked, setAsked] = useState<"" | "build" | "demo">("");
  const ask = (demo: boolean) => async () => { setAsked(demo ? "demo" : "build"); await onStart(demo); setAsked(""); };
  const demoBtn = (
    <Button variant="ghost" disabled={!!asked} onClick={ask(true)} title="Opens a sample interactive class built earlier, not one built for this job">
      <Icon name="sparkle" />Quick demo (instant)</Button>
  );
  if (deep?.status === "succeeded" && deep.url) return (
    <div className="stack">
      <div className="row">
        <a className="btn" href={deep.url} target="_blank" rel="noreferrer"><Icon name="ext" />Open the interactive class</a>
        <span className="small">{deep.demo ? "A sample interactive class built earlier (not made for this job). " : ""}Longer lessons, a simulation and a debate. Opens in a new tab.</span>
      </div>
      {/* The classroom's access cookie is SameSite=Lax, so embedding only works when Pip runs on localhost. */}
      {isLocal && deep.embed_url && <iframe className="frame" src={deep.embed_url} title="Interactive class" style={{ height: "min(70vh, 640px)" }} allow="autoplay; microphone; fullscreen" />}
    </div>
  );
  // While a class builds it keeps going on the server, even if the student leaves this step; the global poll updates it.
  if (deep?.status === "running") return (
    <div className="row spread">
      <p className="small row" style={{ gap: 6 }}><Working label={`Building the interactive class${deep.total ? `: scene ${deep.scenes ?? 0} of ${deep.total}` : ""}. Usually 10 to 15 minutes; it keeps building while you use other steps.`} /></p>
      {demoBtn}
    </div>
  );
  return (
    <div className="row spread">
      <p className="small" style={{ maxWidth: 520 }}>{deep?.status === "failed" ? `${deep.message || "The interactive class couldn't be built"}. Your course above is complete.` : "Want more? Pip can also build a longer interactive class with a simulation and a debate (about 10 to 15 minutes). The quick demo opens a sample interactive class built earlier."}</p>
      <div className="row tight">
        {demoBtn}
        <Button disabled={!!asked} onClick={ask(false)}><Icon name="play" />{deep?.status === "failed" ? "Try again" : "Build the interactive class"}</Button>
      </div>
    </div>
  );
}
