"use client";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { spring } from "@/lib/motion";
import { useJia } from "@/lib/store";
import { listen, onVoice, setDefaultSpeaker, speechSupported, stopSpeaking, type VoiceState } from "@/lib/voice";
import { Readiness, Waveform } from "../graphics/Waveform";
import { Button } from "../ui/Button";
import { Working } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { StageHead } from "../ui/StageHead";
import { ArenaPanel } from "./Arena";
import { Logo } from "./Jobs";

type Mode = "regular" | "competitive";
const MODES: { value: Mode; label: string; rec?: boolean }[] = [{ value: "competitive", label: "Competitive interview", rec: true }, { value: "regular", label: "Regular interview" }];

function Regular({ jobId }: { jobId: string }) {
  const { state, ask, setMood } = useJia();
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const stop = useRef<() => void>(() => {});
  const job = state?.jobs.find((j) => j.id === jobId);
  const r = state?.interview?.[jobId];
  useEffect(() => () => stop.current(), []);
  // While this one-to-one is open, the chat's spoken replies use the interviewer's own voice (not JIA's).
  const iv = r?.interviewer;
  // noDevice: never the robotic device voice here; while a clip is made the interviewer shows as "thinking".
  useEffect(() => { setDefaultSpeaker(iv?.voice ? { voice: iv.voice, style: iv.voice_style, gender: iv.gender, noDevice: true } : null); return () => setDefaultSpeaker(null); }, [iv?.voice, iv?.voice_style, iv?.gender]);
  const [vs, setVs] = useState<VoiceState>("idle");
  useEffect(() => onVoice(setVs), []);
  const who = iv?.name ? iv.name.trim().split(/\s+/)[0] : "The interviewer";
  const mic = () => {
    if (listening) { stop.current(); return; }
    stopSpeaking();
    setListening(true); setMood("listening"); setHeard("");
    let fin = "";
    stop.current = listen((t, f) => { setHeard(t); if (f) fin = t; }, (err) => {
      setListening(false); setMood("idle");
      if (err) setHeard(err); else if (fin.trim()) ask(fin.trim(), { voice: true });
    });
  };
  return (
    <section className="card pad-lg stack" style={{ gap: 20 }}>
      <div className="grid-2" style={{ alignItems: "center", gap: 24 }}>
        <div className="stack">
          <h3 className="h3">Mock interview with JIA</h3>
          <p className="sub" style={{ fontSize: "1rem" }}>Five strict questions for {job ? `${job.title} at ${job.company}` : "this job"}, each scored.</p>
          <div className="row">
            <Button variant="primary" size="lg" onClick={() => ask(job ? `Run a mock interview for ${job.title} at ${job.company}` : "Run a mock interview for my top job", { voice: true })}><Icon name="play" />Start mock interview</Button>
            {speechSupported() && <Button size="lg" variant={listening ? "danger" : "default"} onClick={mic} aria-pressed={listening}><Icon name="mic" />{listening ? "Stop" : "Answer by voice"}{!listening && <span className="rec-badge">Recommended</span>}</Button>}
          </div>
          <p className="small" aria-live="polite">{vs === "preparing" && !listening ? <Working label={`${who} is thinking…`} />
            : vs === "text" ? "Voice unavailable for this reply: read it in the chat."
            : heard || (speechSupported() ? "" : "Voice input needs Chrome or Edge.")}</p>
        </div>
        <div className="stack" style={{ justifyItems: "center" }}>
          <Waveform active={listening || vs === "speaking"} tone={listening ? "red" : "brand"} bars={28} />
          <div style={{ width: "100%" }}><Readiness value={r?.readiness ?? 0} /></div>
          <span className="small">{r?.turns ? `${r.turns} answers practised` : "Not practised yet"}</span>
        </div>
      </div>
    </section>
  );
}

export function Interview() {
  const { state } = useJia();
  const ids = state?.selected?.length ? state.selected : Object.keys(state?.plan ?? {});
  const jobs = (state?.jobs ?? []).filter((j) => ids.includes(j.id));
  const [jobId, setJobId] = useState(state?.arena?.job_id && ids.includes(state.arena.job_id) ? state.arena.job_id : jobs[0]?.id ?? "");
  const [mode, setMode] = useState<Mode>("competitive");
  const done = (id: string) => (state?.interview?.[id]?.turns ?? 0) > 0;
  const doneCount = jobs.filter((j) => done(j.id)).length;
  const at = jobs.findIndex((j) => j.id === jobId);
  const next = [...jobs.slice(at + 1), ...jobs.slice(0, Math.max(0, at))].find((j) => !done(j.id) && j.id !== jobId);
  const goNext = next ? () => { setJobId(next.id); window.scrollTo({ top: 0, behavior: "smooth" }); } : undefined;
  // In the panel room only the interview shows (the app's top bar stays); "Leave room" brings the pickers back.
  const [away, setAway] = useState(false);
  const live = state?.arena?.job_id === jobId && (state.arena.status === "answering" || state.arena.status === "judging");
  const inRoom = mode === "competitive" && live && !away;
  return (
    <div className="stack-lg iv-area">
      {!inRoom && <StageHead eyebrow="Step 8 · Interview" title="Practise until it's easy"
        lead="A panel against AI rivals, or one-to-one. Both use your real jobs."
        art={<div style={{ display: "grid", placeItems: "center", height: "100%" }}><Waveform active bars={18} /></div>} />}
      {!jobs.length ? (
        <div className="soon"><p className="h4">Pick some jobs first</p><p className="small">Interviews follow the jobs you pick.</p></div>
      ) : (
        <>
          {!inRoom && (
            <div className="card iv-setup">
              <div className="iv-setup-top">
                <span className="label" id="ij">Job{jobs.length > 1 && <span className="iv-count" role="status"> · {doneCount === jobs.length ? `all ${jobs.length} done` : `${doneCount} of ${jobs.length} done`}</span>}</span>
                <div className="iv-setup-right">
                  <div className="seg" role="group" aria-label="Interview mode">
                    {MODES.map((o) => (
                      <button key={o.value} type="button" aria-pressed={mode === o.value} onClick={() => setMode(o.value)}>
                        {mode === o.value && <motion.span layoutId="seg-interview-mode" className="seg-pill" transition={spring} />}
                        <span>{o.label}{o.rec && <span className="rec-badge">Recommended</span>}</span>
                      </button>
                    ))}
                  </div>
                  {jobs.length > 1 && next && <Button size="sm" onClick={goNext}>Next interview<Icon name="arrow" size={14} /></Button>}
                </div>
              </div>
              <div className="chips" role="radiogroup" aria-labelledby="ij">
                {jobs.map((j) => (
                  <button key={j.id} type="button" role="radio" aria-checked={jobId === j.id} aria-pressed={jobId === j.id} className="chip iv-job" onClick={() => setJobId(j.id)}>
                    <Logo job={j} size={32} /><span className="iv-job-text">{j.title}<span className="tiny" style={{ display: "block" }}>{j.company}</span>
                      <span className={`iv-state ${done(j.id) ? "done" : "todo"}`}>{done(j.id) ? <><Icon name="check" size={12} />Done</> : "Not done"}</span></span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {mode === "regular" ? <Regular jobId={jobId} /> : <ArenaPanel key={jobId} jobId={jobId} onNext={goNext} nextLabel={next ? `Next interview: ${next.company}` : undefined} away={away} onLeave={() => setAway(true)} onEnter={() => setAway(false)} />}
        </>
      )}
    </div>
  );
}
