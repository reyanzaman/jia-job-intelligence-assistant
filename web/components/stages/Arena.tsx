"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, NotReadyError } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { friendly, useJia } from "@/lib/store";
import type { Arena, ArenaCandidate, ArenaResult, JiaState } from "@/lib/types";
import { listen, onVoice, prefetchVoice, speak, speechSupported, stopSpeaking, type VoiceState } from "@/lib/voice";
import { Waveform } from "../graphics/Waveform";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { useCycle, Working } from "../ui/Controls";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";
import { Sheet } from "../ui/Sheet";

const COLORS: Record<string, string> = { user: "#5848e0", rival_strong: "#0e9a68", rival_peer: "#0a72c9", rival_talker: "#b06a00", interviewer: "#5a5a68" };
/** A button that is working: keeps its colours, shows a spinner and a readable label (never the washed-out disabled look). */
const busy = (on: boolean) => (on ? { className: "loading iv-busy", disabled: true, "aria-busy": true } : {});
const KIND: Record<string, string> = { behavioural: "Behavioural", technical: "Technical", situational: "Situational", why: "Motivation" };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;
type Person = { key: string; name: string; you?: boolean; voice?: string; gender?: "m" | "f"; face?: string; voice_style?: string; rate?: number };
/** What the interviewer says to the student: the CV lead-in, then the question (the server prepares the same clip). */
const askedText = (q: { lead?: string; text: string }) => `${q.lead ?? ""} ${q.text}`.trim();
type Phase = "idle" | "starting" | "sending" | "playback" | "review" | "judging";
/** The interviewer as a speaker: the same voice and style the server used to prepare their clips. */
/** The interviewer's mood (patience kept in code): tints their seat and labels the chip. */
const MOOD_TINT: Record<string, string> = { calm: COLORS.interviewer, impatient: "#b06a00", irritated: "#c2410c", fed_up: "#c0262d" };
const ctrlEnter = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); fn(); } };
/** "What worked" / "What hurt you": labelled, never a bare + or −. */
function Verdict({ good, text, who = "you" }: { good: boolean; text: string; who?: string }) {
  return (
    <div className={`ar-verdict ${good ? "good" : "bad"}`}>
      <span className="ar-tag"><Icon name={good ? "thumbsUp" : "thumbsDown"} size={14} />{good ? "What worked" : `What hurt ${who}`}</span>
      <span className="small">{text || "Nothing noted."}</span>
    </div>
  );
}
/** Read-only CV of one seat: the student's own (as JIA read it) or a short one for a fictional rival. */
function CvSheet({ c, onClose }: { c: ArenaCandidate | null; onClose: () => void }) {
  const cv = c?.cv;
  const skills = cv?.skills?.length ? cv.skills : c?.skills ?? [];
  return (
    <Sheet open={!!c} onClose={onClose} title={c ? `${c.you && c.name !== "You" ? `${c.name} (you)` : c.name}: CV` : "CV"}>
      {c && (
        <div className="stack ar-cv">
          {!c.you && <p className="tiny">A fictional candidate, made up for this practice interview.</p>}
          {cv?.headline && <p className="small">{cv.headline}</p>}
          {!!cv?.experience?.length && (
            <section><span className="label">Experience</span>
              {cv.experience.map((e, i) => (
                <div key={i} className="ar-cv-item"><b className="small">{[e.title, e.org].filter(Boolean).join(", ")}</b>{e.dates && <span className="tiny">{e.dates}</span>}
                  {!!e.bullets?.length && <ul className="small">{e.bullets.map((b, j) => <li key={j}>{b}</li>)}</ul>}</div>
              ))}
            </section>
          )}
          {!!cv?.projects?.length && (
            <section><span className="label">Projects</span>
              {cv.projects.map((p, i) => <div key={i} className="ar-cv-item"><b className="small">{p.name}</b>{!!p.tech?.length && <span className="tiny">{p.tech.join(", ")}</span>}</div>)}
            </section>
          )}
          {!!cv?.education?.length && (
            <section><span className="label">Education</span>
              {cv.education.map((e, i) => <div key={i} className="ar-cv-item"><b className="small">{[e.degree, e.school].filter(Boolean).join(", ")}</b>{e.dates && <span className="tiny">{e.dates}</span>}</div>)}
            </section>
          )}
          {skills.length > 0 && <section><span className="label">Skills</span><div className="chips" style={{ marginTop: 6 }}>{skills.map((s) => <span key={s} className="pill">{s}</span>)}</div></section>}
          {!cv && <p className="small">{c.months ?? 0} months of experience.</p>}
          <Button onClick={onClose}>Close</Button>
        </div>
      )}
    </Sheet>
  );
}
const ivPerson = (a: Arena | null | undefined): Person => ({ key: "interviewer", name: a?.interviewer.name ?? "Interviewer", voice: a?.interviewer.voice || "Achird", gender: a?.interviewer.gender, face: a?.interviewer.face, voice_style: a?.interviewer.mood_style || a?.interviewer.voice_style });

function Seat({ c, speaking, thinking, answered, size = 64, label = true, tint }: { c: { key: string; name: string; you?: boolean; face?: string }; speaking: boolean; thinking?: boolean; answered?: boolean; size?: number; label?: boolean; tint?: string }) {
  const reduce = useReducedMotion();
  const color = tint ?? COLORS[c.key] ?? "#5848e0";
  return (
    <div style={{ display: "grid", justifyItems: "center", gap: 6, position: "relative", minWidth: 0 }}>
      <div style={{ position: "relative", width: size, height: size }}>
        {thinking && <span className="iv-thinking" aria-hidden style={{ "--c": color } as React.CSSProperties}><i /><i /><i /></span>}
        {speaking && !reduce && (
          <motion.span aria-hidden style={{ position: "absolute", inset: 0, borderRadius: "50%", border: `3px solid ${color}` }}
            animate={{ scale: [1, 1.45], opacity: [0.8, 0] }} transition={{ duration: 1, repeat: Infinity }} />
        )}
        <motion.span animate={{ scale: speaking ? 1.08 : 1, opacity: answered === false ? 0.55 : 1 }} transition={spring}
          style={{ position: "absolute", inset: 0, borderRadius: "50%", display: "grid", placeItems: "center", color: "#fff", fontWeight: 800, fontSize: size * 0.36,
            background: `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${color} 60%, white), ${color})`, boxShadow: speaking ? `0 0 0 4px color-mix(in srgb, ${color} 30%, transparent), var(--shadow-2)` : "var(--shadow-1)" }}>
          {c.face ? <img src={c.face} alt="" draggable={false} style={{ width: "100%", height: "100%", borderRadius: "50%", objectFit: "cover" }} /> : c.name.trim()[0]?.toUpperCase()}
        </motion.span>
        {answered && !thinking && <span aria-label="answered" style={{ position: "absolute", right: -2, bottom: -2, width: 20, height: 20, borderRadius: "50%", background: "var(--mint)", color: "#fff", display: "grid", placeItems: "center", border: "2px solid var(--panel)" }}><Icon name="check" size={12} /></span>}
      </div>
      {label && <b style={{ fontSize: 13, textAlign: "center", lineHeight: 1.2, overflowWrap: "anywhere" }}>{c.you && c.name !== "You" ? `${c.name} (you)` : c.name}</b>}
    </div>
  );
}

function Result({ a, onAgain, onApply, onNext, nextLabel, busy: starting }: { a: Arena; onAgain: () => void; onApply: () => void; onNext?: () => void; nextLabel?: string; busy: boolean }) {
  const r = a.result as ArenaResult;
  const board = [...r.board].sort((x, y) => y.total - x.total);
  const winner = board[0];
  const user = board.find((b) => b.you);
  const deliveries = a.rounds.map((x) => x.delivery).filter(Boolean) as NonNullable<Arena["rounds"][number]["delivery"]>[];
  const spoken = deliveries.filter((d) => d.spoken && d.wpm);
  const wpm = spoken.length ? Math.round(spoken.reduce((s, d) => s + d.wpm, 0) / spoken.length) : null;
  const fillers = deliveries.reduce((s, d) => s + (d.fillers || 0), 0);
  const words = deliveries.reduce((s, d) => s + (d.words || 0), 0);
  const vsYou = r.why.find((w) => w.you);
  return (
    <div className="stack-lg">
      <motion.section className="card pad-lg" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={spring}
        style={{ textAlign: "center", display: "grid", justifyItems: "center", gap: 12, background: r.you_won ? "linear-gradient(180deg, var(--mint-soft), var(--panel))" : "linear-gradient(180deg, var(--brand-soft), var(--panel))" }}>
        <motion.svg width="56" height="40" viewBox="0 0 56 40" initial={{ y: -30, opacity: 0, rotate: -12 }} animate={{ y: 0, opacity: 1, rotate: 0 }} transition={{ type: "spring", bounce: 0.5, duration: 0.8, delay: 0.3 }} aria-hidden>
          <path d="M4 34 L8 8 L20 20 L28 4 L36 20 L48 8 L52 34 Z" fill="#f5b301" stroke="#b07d00" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="28" cy="4" r="3" fill="#fff3c4" /><circle cx="8" cy="8" r="3" fill="#fff3c4" /><circle cx="48" cy="8" r="3" fill="#fff3c4" />
        </motion.svg>
        <Seat c={{ key: winner?.key ?? "user", name: winner?.name ?? r.winner, you: winner?.you, face: a.candidates.find((c) => c.key === winner?.key)?.face }} speaking={false} size={84} />
        <h2 className="h2">{r.you_won ? "You got the offer." : `${r.winner} got the offer.`}</h2>
        <p className="sub">{r.you_won ? "The panel ranked you first." : `You placed #${r.rank} of ${board.length}.`} {a.title} at {a.company}.</p>
      </motion.section>

      <section className="card pad-lg" aria-labelledby="lb-h">
        <h3 id="lb-h" className="h4" style={{ marginBottom: 4 }}>Leaderboard</h3>
        {r.weights?.length ? <p className="tiny" style={{ marginBottom: 16 }}>Total = {r.weights.map((w) => `${w.label} ${Math.round(w.weight * 100)}%`).join(" + ")}, each out of 10. Content is the blind panel&apos;s score; delivery is mostly measured from what was said; composure counts stumbles and how follow-ups went.</p> : <div style={{ height: 12 }} />}
        <ol className="stack" style={{ listStyle: "none", margin: 0, padding: 0, gap: 12 }}>
          {board.map((b, i) => (
            <motion.li key={b.key} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={stagger(i, 0.15)}
              style={{ display: "grid", gridTemplateColumns: "32px 1fr auto", gap: 12, alignItems: "center", padding: 12, borderRadius: 14, background: b.you ? "var(--brand-soft)" : "var(--panel-2)", border: "1px solid var(--line)" }}>
              <b className="h4 num" style={{ textAlign: "center" }}>{i + 1}</b>
              <div className="stack" style={{ gap: 6, minWidth: 0 }}>
                <b>{b.name}{b.you && b.name !== "You" ? " (you)" : ""}{i === 0 ? " 👑" : ""}</b>
                {b.adjust?.map((x) => <span key={x.reason} className={`ar-adj ${x.points < 0 ? "minus" : "plus"}`}>{x.points > 0 ? "+" : "−"}{Math.abs(x.points)} · {x.reason}</span>)}
                {b.parts?.length ? (
                  <div className="ar-parts" aria-label={`Why ${b.name} scored ${b.total}`}>
                    {b.parts.map((c) => (
                      <div key={c.key} className="tiny ar-part">
                        <span>{c.label} <span className="num">{c.score}</span><span className="ar-w"> · {Math.round(c.weight * 100)}%</span></span>
                        <span className="progress" style={{ height: 6 }}><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: c.score / 10 }} transition={{ ...spring, duration: 0.9, delay: 0.3 + i * 0.15 }} style={{ background: COLORS[b.key] ?? "var(--brand)" }} /></span>
                      </div>
                    ))}
                    <span className="tiny ar-sig">Panel: {b.criteria.map((c) => `${c.label} ${c.score}`).join(" · ")}{b.signals ? ` · measured: ${b.signals.words} words an answer, ${b.signals.per_min} fillers a minute${b.events?.length ? `, ${b.events.length} stumble${b.events.length > 1 ? "s" : ""}` : ""}` : ""}</span>
                  </div>
                ) : <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 6 }}>
                  {b.criteria.map((c) => (
                    <div key={c.key} className="tiny" style={{ display: "grid", gap: 2 }}>
                      <span>{c.label} <span className="num">{c.score}</span></span>
                      <span className="progress" style={{ height: 6 }}><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: c.score / 10 }} transition={{ ...spring, duration: 0.9, delay: 0.3 + i * 0.15 }} style={{ background: COLORS[b.key] ?? "var(--brand)" }} /></span>
                    </div>
                  ))}
                </div>}
              </div>
              <b className="h3"><CountUp to={b.total} decimals={1} /></b>
            </motion.li>
          ))}
        </ol>
      </section>

      {user && (
        <section className="card pad-lg stack" aria-labelledby="fb-h">
          <h3 id="fb-h" className="h4">Your feedback</h3>
          <div className="grid-2" style={{ alignItems: "start" }}>
            <div className="stack" style={{ gap: 10 }}>
              <span className="label">Answer by answer</span>
              <ol className="ar-notes">
                {a.rounds.map((rd, i) => (
                  <li key={i}><span className="tiny">{KIND[rd.q.kind] ?? "Question"} · Q{i + 1}</span><b className="small" style={{ color: "var(--ink)" }}>{rd.q.text}</b>
                    <span className="small">{user.notes?.[i] || "No note from the panel for this answer."}</span></li>
                ))}
              </ol>
            </div>
            <div className="stack" style={{ gap: 12 }}>
              <span className="label">Do this next time</span>
              {user.tips?.length ? <ol className="ar-tips">{user.tips.map((t) => <li key={t}>{t}</li>)}</ol> : <p className="small">The panel gave no extra tips.</p>}
              <Verdict good text={user.strength} />
              <Verdict good={false} text={user.weakness} />
              {!r.you_won && winner && (
                <div className="ar-callout">
                  <b className="small" style={{ color: "var(--ink)" }}>What {first(winner.name)} did better</b>
                  <p className="small">{winner.strength}</p>
                  {vsYou && vsYou.edges.length > 0 && <p className="tiny">Ahead of you by {vsYou.margin} points · {vsYou.edges.join(" · ")}</p>}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      <div className="grid-2" style={{ alignItems: "start" }}>
        <section className="card stack" aria-labelledby="why-h">
          <h3 id="why-h" className="card-title">Why {r.winner} was chosen</h3>
          {r.why.map((w) => (
            <div key={w.vs} className="stack" style={{ gap: 4, padding: 12, borderRadius: 12, background: w.you ? "var(--brand-soft)" : "var(--panel-2)" }}>
              <b className="small" style={{ color: "var(--ink)" }}>vs {w.you ? "you" : w.vs} · ahead by <span className="num">{w.margin}</span> points</b>
              {w.edges.length ? <ul style={{ margin: 0, paddingLeft: 18 }} className="small">{w.edges.map((e) => <li key={e}>{e}</li>)}</ul> : <span className="small">Level on every criterion; the weighted total decided it.</span>}
            </div>
          ))}
          {r.market_note && <p className="small"><b style={{ color: "var(--ink)" }}>Market note:</b> {r.market_note}</p>}
        </section>
        <div className="stack">
          {user && (
            <section className="card stack" aria-labelledby="del-h">
              <h3 id="del-h" className="card-title">Your delivery</h3>
              <div className="kpis" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
                <div className="kpi"><b>{wpm ?? "—"}</b><span>words / min{wpm ? ` · ${spoken[spoken.length - 1]?.pace ?? ""}` : " (typed)"}</span></div>
                <div className="kpi"><b>{fillers}</b><span>fillers (um, like)</span></div>
                <div className="kpi"><b>{words}</b><span>words in total</span></div>
              </div>
              {r.feedback?.length ? <ul className="ar-feedback">{r.feedback.map((f) => <li key={f}>{f}</li>)}</ul> : null}
              <p className="tiny">{wpm ? "130–170 words a minute sounds calm and clear." : "Answer by voice next time to get pace and pause feedback."}</p>
            </section>
          )}
          <section className="card stack" aria-labelledby="sw-h">
            <h3 id="sw-h" className="card-title">The rivals</h3>
            {board.filter((b) => !b.you).map((b) => (
              <div key={b.key} className="small" style={{ display: "grid", gap: 6 }}>
                <b style={{ color: "var(--ink)" }}>{b.name}</b>
                <Verdict good text={b.strength} />
                <Verdict good={false} text={b.weakness} who="them" />
              </div>
            ))}
          </section>
        </div>
      </div>
      <div className="ar-actions">
        {onNext && <Button variant="primary" size="lg" onClick={onNext} disabled={starting}><Icon name="play" /><span className="ar-btn-label">{nextLabel || "Next interview"}</span></Button>}
        <Button variant={onNext ? "default" : "primary"} size="lg" onClick={onAgain} {...busy(starting)}>{starting ? <Working label="Seating a new panel…" /> : <><Icon name="reset" /><span className="ar-btn-label">Practise again</span></>}</Button>
        <Button size="lg" onClick={onApply}><span className="ar-btn-label">{r.you_won ? "Continue to apply" : "Continue to apply anyway"}</span><Icon name="arrow" /></Button>
      </div>
    </div>
  );
}

/** Competitive interview: the user and two AI rivals face one interviewer; code picks the winner.
 *  away: the user left the room (the interview is kept; a small card offers the way back in). */
export function ArenaPanel({ jobId, onNext, nextLabel, away, onLeave, onEnter }: { jobId: string; onNext?: () => void; nextLabel?: string; away?: boolean; onLeave?: () => void; onEnter?: () => void }) {
  const { state, setState, go, setMood } = useJia();
  const a = state?.arena && state.arena.job_id === jobId ? state.arena : null;
  const [cvOf, setCvOf] = useState<ArenaCandidate | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [err, setErr] = useState("");
  const [retrying, setRetrying] = useState("");
  const [off, setOff] = useState(false);
  const [text, setText] = useState("");
  const [sound, setSound] = useState(true);
  const [listening, setListening] = useState(false);
  const [failed, setFailed] = useState(false);  // a server call failed (not a mic error): offer "Send again"
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [review, setReview] = useState(-1); // round shown in playback/review
  const [shown, setShown] = useState(0); // rivals revealed in the current playback
  const [probeAt, setProbeAt] = useState(-1); // rival index whose interviewer follow-up is showing
  const [elapsed, setElapsed] = useState(0);
  const [probe, setProbe] = useState(""); // the interviewer cut in on the user's answer
  const [asking, setAsking] = useState<{ key: string; text: string; busy: boolean } | null>(null);
  const [reply, setReply] = useState({ text: "", busy: false });
  const [confirmSkip, setConfirmSkip] = useState(false); // the one-line warning before declining a rival's question
  const [peerShown, setPeerShown] = useState(false); // this round's rival-to-rival question is on screen
  const [vs, setVs] = useState<VoiceState>("idle");
  useEffect(() => onVoice(setVs), []);
  const reduce = useReducedMotion();
  const [mod, setMod] = useState("Ctrl"); // ⌘ on a Mac (read after mount, so server and client render the same first)
  useEffect(() => { if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setMod("⌘"); }, []);
  const spokenRef = useRef<{ t0: number; secs: number | null; spoken: boolean; last?: number; silences?: number }>({ t0: 0, secs: null, spoken: false });
  const stopRef = useRef<() => void>(() => {});
  const cut = useRef<() => void>(() => {}); // ends whatever line is being spoken, right now
  const skip = useRef<"none" | "one" | "all">("none");
  const runId = useRef(0); // a new playback (or unmount) invalidates the old loop
  const soundRef = useRef(sound);
  const alive = useRef(true);
  useEffect(() => { soundRef.current = sound; }, [sound]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; runId.current++; cut.current(); stopSpeaking(); stopRef.current(); }; }, []);

  const rivals = useMemo(() => (a?.candidates ?? []).filter((c) => !c.you), [a]);
  const user = a?.candidates.find((c) => c.you) ?? { key: "user", name: "You", you: true };

  /** Calls the server; a busy AI (503/502/network) is retried three times with a visible label before asking the user. */
  const call = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setErr(""); setFailed(false);
    for (let i = 0; ; i++) {
      try { const r = await fn(); setRetrying(""); return r; }
      catch (e) {
        const busy = (e instanceof ApiError && [502, 503, 504, 429].includes(e.status)) || e instanceof TypeError;
        if (busy && i < 3 && alive.current) { setRetrying(`AI is busy, retrying (${i + 1} of 3)…`); await wait(2500 * (i + 1)); continue; }
        setRetrying("");
        if (e instanceof NotReadyError) setOff(true);
        else setFailed(true), setErr(busy ? "The AI is still busy. Nothing is lost: press the button again in a moment." : friendly(e));
        return null;
      }
    }
  }, []);
  const save = useCallback((s: JiaState | null) => { if (s && alive.current) setState(s); return s; }, [setState]);

  /** One person speaks one line. `style` is this round's voice instruction for them (their mood in this answer).
   *  Resolves true when the line ran to its end, false when it was cut short. */
  const say = useCallback((p: Person, line: string, style?: string) => new Promise<boolean>((resolve) => {
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fin = (whole = true) => { if (done) return; done = true; clearTimeout(timer); if (alive.current) { setSpeaker(null); setMood("idle"); } resolve(whole); };
    cut.current(); // never two voices at once
    cut.current = () => { stopSpeaking(); fin(false); };
    if (!alive.current || !line.trim()) { fin(); return; }
    setSpeaker(p.key);
    if (soundRef.current) {
      // a short, uneven gap before each speaker, as in a real room (250-700 ms; see unlockd/arena.py [8])
      timer = setTimeout(() => { if (!done) speak(line, () => setMood("speaking"), { voice: p.voice, style: style || p.voice_style, rate: p.rate, room: true, noDevice: true }).then(() => fin(), () => fin()); }, 250 + Math.random() * 450);
    }
    else timer = setTimeout(() => fin(), Math.min(6000, 900 + line.length * 22));
  }), [setMood]);
  const interviewer: Person = useMemo(() => ivPerson(a), [a]);

  // Ask the current question aloud whenever a new one appears.
  const asked = useRef("");
  const q = a && a.status === "answering" && phase === "idle" ? a.questions[a.turn] : null;
  const [intro, setIntro] = useState(false); // the interviewer's welcome is being said (before the first question)
  useEffect(() => {
    if (!a || !q || away || asked.current === `${a.job_id}-${a.turn}-${a.questions.length}`) return;
    const key = asked.current = `${a.job_id}-${a.turn}-${a.questions.length}`;
    setElapsed(0); setProbe("");
    const welcome = a.turn === 0 && !a.rounds.length && !a.pending_probe ? a.intro : "";
    void (async () => {
      if (welcome) {
        setIntro(true);
        const heard = await say(interviewer, welcome);
        if (alive.current) setIntro(false);
        if (!heard) return; // cut short (skip, mic, leaving): the question stays on screen, unread
      }
      if (asked.current === key) await say(interviewer, askedText(q));
    })();
  }, [a, q, say, interviewer, away]);
  useEffect(() => {
    if (!q) return;
    const t = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(t);
  }, [q]);

  const playback = useCallback(async (arena: Arena, idx: number) => {
    const my = ++runId.current;
    const round = arena.rounds[idx];
    if (!round) return;
    const rv = arena.candidates.filter((c) => !c.you) as Person[];
    const iv = ivPerson(arena);
    const who = (k: string) => rv.find((r) => r.key === k);
    // Fetch every clip of the round now, in speaking order: each one downloads while the one before it plays.
    const st = (k: string) => round.voice?.[k] || who(k)?.voice_style || ""; // this round's mood for each rival
    if (soundRef.current) {
      if (round.react) prefetchVoice(round.react, iv.voice, iv.voice_style);
      for (const r of rv) {
        const rp = round.repeats?.[r.key];
        if (rp) { prefetchVoice(rp.ask, r.voice, st(r.key)); prefetchVoice(rp.again, iv.voice, iv.voice_style); }
        prefetchVoice(round.answers[r.key] ?? "", r.voice, st(r.key));
        const p = round.probes?.[r.key];
        if (p) { prefetchVoice(p.q, iv.voice, iv.voice_style); prefetchVoice(p.a, r.voice, st(r.key)); }
      }
      const pe = round.peer;
      if (pe) { prefetchVoice(pe.q, who(pe.from)?.voice, st(pe.from)); prefetchVoice(pe.a, who(pe.to)?.voice, st(pe.to)); }
      const nextQ = arena.questions[idx + 1];
      if (nextQ) prefetchVoice(askedText(nextQ), iv.voice, iv.voice_style);
    }
    skip.current = "none";
    setReview(idx); setShown(0); setProbeAt(-1); setPeerShown(false); setAsking(null); setConfirmSkip(false); setPhase("playback");
    const live = () => my === runId.current && skip.current !== "all";
    if (round.react && live()) await say(iv, round.react); // their reaction to your answer, in their current mood
    for (let i = 0; i < rv.length && live(); i++) {
      skip.current = "none";
      setShown(i + 1);
      const rp = round.repeats?.[rv[i].key];
      if (rp) { // "Sorry, could you repeat the question?" (decided in code), then the answer
        await say(rv[i], rp.ask, st(rv[i].key));
        if (live() && skip.current === "none") await say(iv, rp.again);
      }
      if (live() && skip.current === "none") await say(rv[i], round.answers[rv[i].key] ?? "", st(rv[i].key));
      const p = round.probes?.[rv[i].key];
      if (p && live() && skip.current === "none") {
        setProbeAt(i);
        await say(iv, p.q);
        if (live() && skip.current === "none") await say(rv[i], p.a, st(rv[i].key));
      }
    }
    const pe = round.peer;
    const pf = pe && who(pe.from), pt = pe && who(pe.to);
    if (pe && pf && pt && live()) {
      skip.current = "none";
      setPeerShown(true);
      await say(pf, pe.q, st(pe.from));
      if (live() && skip.current === "none") await say(pt, pe.a, st(pe.to));
    }
    if (my !== runId.current) return;
    skip.current = "none";
    setShown(99); setProbeAt(99); setPeerShown(true); setPhase("review");
  }, [say]);

  const skipOne = () => { skip.current = "one"; cut.current(); };
  const skipAll = () => { skip.current = "all"; cut.current(); };

  const start = async () => {
    onEnter?.();
    runId.current++; cut.current(); stopSpeaking();
    setPhase("starting"); asked.current = ""; setReview(-1); setText(""); setProbe("");
    prefetchQ(save(await call(() => api.arenaStart(jobId))));
    setPhase("idle");
  };

  const judge = useCallback(async () => {
    runId.current++; cut.current();
    setPhase("judging");
    save(await call(() => api.arenaJudge()));
    setPhase("idle");
  }, [call, save]);

  /** skipped: an honest "I don't know this one" is sent for the student (the server writes it); it counts against them. */
  const cutIn = probe || a?.pending_probe || ""; // after a reload the server still knows about the follow-up
  const send = async (skipped = false) => {
    const ans = text.trim();
    if ((!ans && !skipped) || !a || phase === "sending") return;
    if (listening) stopRef.current();
    cut.current();
    const idx = a.turn;
    const meta = spokenRef.current;
    setPhase("sending");
    const s = await call(() => api.arenaAnswer(ans, meta.spoken ? meta.secs : null, meta.spoken, !!cutIn, meta.spoken ? meta.silences ?? 0 : 0, skipped));
    if (!s?.arena) { setPhase("idle"); return; } // busy: the typed answer stays in the box
    save(s);
    if (s.probe) { // the interviewer cuts in: the answer becomes its own message above, the box is cleared for the reply
      setPhase("idle"); setProbe(s.probe); setText(""); spokenRef.current = { t0: 0, secs: null, spoken: false };
      void say(ivPerson(s.arena), s.probe); // in the mood the answer just put them in
      return;
    }
    setText(""); setProbe(""); spokenRef.current = { t0: 0, secs: null, spoken: false };
    if (s.finished) { setPhase("idle"); return; } // the server already moved on: its state decides the screen
    await playback(s.arena, idx);
  };

  const mic = () => {
    if (listening) { stopRef.current(); return; }
    cut.current();
    setListening(true); setMood("listening");
    const base = text ? text.trim() + " " : "";
    const prev = spokenRef.current.spoken ? spokenRef.current.silences ?? 0 : 0; // a second take adds to the first
    spokenRef.current = { t0: performance.now(), secs: null, spoken: true, last: performance.now(), silences: prev };
    stopRef.current = listen((t, fin) => {
      const now = performance.now(), m = spokenRef.current;
      if (now - (m.last ?? now) > 3000) m.silences = (m.silences ?? 0) + 1; // a pause over 3 s mid-answer
      m.last = now;
      setText(base + t);
      if (fin) spokenRef.current.secs = Math.round((performance.now() - spokenRef.current.t0) / 100) / 10;
    }, (e) => { setListening(false); setMood("idle"); if (e) setErr(e); });
  };

  const askRival = async () => {
    if (!asking || asking.busy || !a) return;
    const c = rivals.find((r) => r.key === asking.key) as Person | undefined;
    const question = asking.text.trim();
    if (!c || question.length < 5) { setErr("Ask a full question (a few words)."); return; }
    setAsking({ ...asking, busy: true });
    const s = save(await call(() => api.arenaAsk(c.key, question)));
    if (!s?.arena) { setAsking((x) => x && { ...x, busy: false }); return; }
    setAsking(null);
    const ex = s.arena.rounds[s.arena.rounds.length - 1]?.asks?.find((x) => x.to === c.key);
    if (ex) void say(c, ex.a);
  };
  const prefetchQ = (s: JiaState | null) => { const x = s?.arena; if (x && soundRef.current && x.questions[x.turn]) { const iv = ivPerson(x); prefetchVoice(askedText(x.questions[x.turn]), iv.voice, iv.voice_style); } };

  const sendReply = async (declined: boolean) => {
    if (reply.busy) return;
    if (declined && !confirmSkip) { setConfirmSkip(true); return; } // warn once first: declining costs points
    cut.current();
    setReply((r) => ({ ...r, busy: true }));
    const s = save(await call(() => api.arenaReply(declined ? "" : reply.text)));
    setReply(s ? { text: "", busy: false } : (r) => ({ ...r, busy: false }));
    if (s) setConfirmSkip(false);
  };

  // A rival's question for the user is written in the background: poll until it is ready (or quietly gone).
  const cur = review >= 0 ? a?.rounds[review] : undefined;
  const ch = phase === "review" ? cur?.challenge : undefined;
  const chFrom = ch ? (rivals.find((r) => r.key === ch.from) as Person | undefined) : undefined;
  useEffect(() => {
    if (ch?.status !== "running") return;
    let n = 0;
    const t = setInterval(async () => {
      n++;
      try { const g = await api.arenaGet(); const c2 = g.arena?.rounds[review]?.challenge; if (c2 && c2.status !== "running" && state) setState({ ...state, arena: g.arena }); }
      catch { /* keep polling a little longer */ }
      if (n > 20) clearInterval(t);
    }, 1500);
    return () => clearInterval(t);
  }, [ch?.status, review, state, setState]);
  const spokeCh = useRef("");
  useEffect(() => {
    if (!away && ch?.status === "ready" && ch.a == null && chFrom && spokeCh.current !== ch.q) { spokeCh.current = ch.q; void say(chFrom, ch.q); }
  }, [ch, chFrom, say, away]);

  // The transcript scrolls inside its own box: keep the newest line in view as the round plays.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [shown, probeAt, peerShown, ch?.status, review, phase, asking?.key, reduce]);

  /** Leave the room: everyone stops talking, the round in progress is shown in full, and the interview waits. */
  const leave = () => {
    runId.current++; cut.current(); stopSpeaking();
    if (listening) stopRef.current();
    if (phase === "playback") { setShown(99); setProbeAt(99); setPeerShown(true); setPhase("review"); }
    asked.current = ""; // coming back reads the current question again
    onLeave?.();
  };

  // Reloaded or came back while the panel was deciding: ask for the verdict (auto-retries), never a dead end.
  const autoJudged = useRef(false);
  useEffect(() => {
    if (a?.status !== "judging" || phase !== "idle" || review >= 0 || autoJudged.current) return;
    autoJudged.current = true;
    void judge();
  }, [a?.status, phase, review, judge]);

  const sendLabel = useCycle(["Sending your answer…", "Rivals are finishing their answers…", "Almost there…"], phase === "sending", 2600);
  const startLabel = useCycle(["Seating the panel…", "Writing four questions for this job…", "Briefing your two rivals…", "Almost ready…"], phase === "starting", 2600);
  const preparing = vs === "preparing" && !!speaker; // a voice clip is still being made: that person is "thinking"
  const nameOf = (k: string | null) => (k === "interviewer" ? a?.interviewer.name : a?.candidates.find((c) => c.key === k)?.name) ?? "";
  const voiceNote = sound && speaker && (preparing || vs === "text") ? (
    <div className="iv-voice-note" role="status" aria-live="polite">
      {preparing ? <Working label={`${first(nameOf(speaker))} is thinking…`} /> : <span>Voice unavailable for this line: read it on screen.</span>}
    </div>
  ) : null;
  const judgeLabel = useCycle(["Reading every transcript…", "Scoring each answer blind…", "Weighing follow-ups and questions…", "Adding up the totals…"], phase === "judging", 3500);

  if (off) return <ComingOnline what="The competitive interview" />;
  if (!a) {
    return (
      <div className="card pad-lg stack" style={{ justifyItems: "center", textAlign: "center" }}>
        <div className="row" style={{ justifyContent: "center", gap: 16 }}>
          {["user", "rival_strong", "rival_talker"].map((k, i) => (
            <motion.div key={k} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={stagger(i, 0.1)}>
              <Seat c={{ key: k, name: k === "user" ? "You" : "?", you: k === "user" }} speaking={false} size={56} />
            </motion.div>
          ))}
        </div>
        <h3 className="h3">Three candidates. One offer.</h3>
        <p className="sub" style={{ maxWidth: 560 }}>You and two AI rivals, same questions, blind panel.</p>
        <p className="small">4 questions · about 14 minutes</p>
        <Button variant="primary" size="lg" onClick={start} {...busy(phase === "starting")}>{phase === "starting" ? <Working label={retrying || startLabel} /> : <><Icon name="play" />Enter the panel room</>}</Button>
        {err && <p className="err" role="alert">{err}</p>}
      </div>
    );
  }
  if (a.status === "done" && a.result && phase !== "playback" && phase !== "review") {
    return <Result a={a} onAgain={start} onApply={() => go("apply")} onNext={onNext} nextLabel={nextLabel} busy={phase === "starting"} />;
  }

  const inRound = (phase === "playback" || phase === "review") && !!cur;
  const curIdx = inRound ? review : Math.min(a.turn, a.questions.length - 1);
  const question = inRound ? cur!.q : a.questions[curIdx];
  const answeredKeys = new Set(inRound ? ["user", ...rivals.slice(0, shown).map((r) => r.key)] : []);
  const total = a.questions.length;
  const left = Math.max(1, Math.ceil(((a.est_minutes ?? total * 4) * (total - curIdx)) / total));
  const asksLeft = a.asks_left ?? 0;
  const pendingCh = ch && (ch.status === "running" || (ch.status === "ready" && ch.a == null));
  const last = a.status !== "answering";

  if (away && a.status !== "done") {
    return (
      <div className="card pad-lg stack" style={{ justifyItems: "center", textAlign: "center" }}>
        <h3 className="h3">Your interview is paused</h3>
        <p className="sub">{a.title} at {a.company} · question {Math.min(a.turn + 1, a.questions.length)} of {a.questions.length}</p>
        <div className="ar-actions" style={{ justifyContent: "center" }}>
          <Button variant="primary" size="lg" onClick={onEnter}><Icon name="play" />Back to the room</Button>
          <Button size="lg" onClick={start} {...busy(phase === "starting")}>{phase === "starting" ? <Working label={retrying || startLabel} /> : <><Icon name="reset" />Start over</>}</Button>
        </div>
        {err && <p className="err" role="alert">{err}</p>}
      </div>
    );
  }

  const mood = a.mood && (
    <motion.span key={a.mood.level} className={`iv-mood ${a.mood.level}`} title={`Patience ${a.mood.patience} of 100: drops with vague or skipped answers, recovers with strong ones`}
      initial={reduce ? false : { scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={spring}>
      <Icon name="gauge" size={14} />Mood: {a.mood.label}
    </motion.span>
  );
  return (
    <div className="iv-area ar-stage">
      <CvSheet c={cvOf} onClose={() => setCvOf(null)} />
      <section className="card ar-room" aria-label="Panel room">
        <div className="ar-room-top">
          <Button size="sm" variant="ghost" onClick={leave} title="Leave the room. Your interview is kept."><Icon name="back" size={14} />Leave room</Button>
          <span className="tiny num" aria-live="polite">Q{curIdx + 1} of {total} · ~{left} min</span>
          <Button size="sm" icon variant="ghost" onClick={() => { setSound((s) => !s); cut.current(); }} aria-pressed={sound} aria-label={sound ? "Mute the panel" : "Unmute the panel"}><Icon name={sound ? "speaker" : "mute"} size={16} /></Button>
        </div>
        <span className="ar-dots" aria-hidden>
          {a.questions.map((_, i) => <motion.span key={i} animate={{ width: i === curIdx ? 24 : 8, background: i < curIdx ? "var(--mint)" : i === curIdx ? "var(--brand)" : "var(--line-2)" }} style={{ height: 8, borderRadius: 4, display: "inline-block" }} />)}
        </span>
        <p className="tiny ar-job"><b>{a.title}</b> · {a.company}{a.where ? ` · ${a.where}` : ""}</p>
        <div className="ar-iv">
          <Seat c={{ key: "interviewer", name: a.interviewer.name, face: a.interviewer.face }} speaking={speaker === "interviewer" && !preparing} thinking={speaker === "interviewer" && preparing} size={56} label={false} tint={MOOD_TINT[a.mood?.level ?? "calm"]} />
          <div className="stack" style={{ gap: 4, minWidth: 0 }}>
            <b className="small" style={{ color: "var(--ink)" }}>{a.interviewer.name}</b>
            <span className="tiny">{a.interviewer.title} · interviewer</span>
            <span role="status" aria-live="polite">{mood}</span>
          </div>
        </div>
        <AnimatePresence mode="wait">
          <motion.blockquote key={question?.text} initial={{ opacity: 0, y: 10, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -10 }} transition={spring}
            aria-live="polite" className="ar-question">
            <span className="pill brand" style={{ marginBottom: 6 }}>{KIND[question?.kind] ?? "Question"}</span>
            {question?.lead && !inRound && <p className="small ar-lead">{question.lead}</p>}
            <p className="ar-qtext">{question?.text}</p>
          </motion.blockquote>
        </AnimatePresence>
        <div className="ar-seats">
          {[user as ArenaCandidate, ...rivals].map((c) => (
            <button key={c.key} type="button" className="ar-seat" onClick={() => setCvOf(c)} aria-label={`View ${c.you ? "your" : `${c.name}'s`} CV`}>
              <Seat c={c} speaking={(speaker === c.key && !preparing) || (c.you === true && listening)} thinking={speaker === c.key && preparing} answered={inRound ? answeredKeys.has(c.key) : undefined} size={44} />
              <span className="tiny ar-cvlink"><Icon name="file" size={12} />{c.you ? "Your CV" : c.persona?.vibe ? `${c.persona.vibe} · CV` : "CV"}</span>
            </button>
          ))}
        </div>
        {!inRound && voiceNote}
      </section>

      {inRound ? (
        <section className="card ar-talk" aria-label="This round's answers">
          <div className="ar-talk-head"><b>Round {curIdx + 1}</b>{mood && <span className="ar-mood-sm">{mood}</span>}</div>
          <div className="ar-log" ref={logRef} aria-live="polite">
            <motion.div initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="ar-bubble me">{cur!.answers.user}</motion.div>
            {cur!.probes?.user && <div className="ar-cut"><b>{first(a.interviewer.name)} cut in:</b> {cur!.probes.user.q}</div>}
            {cur!.probes?.user?.a && !cur!.probes.user.a.startsWith("(added") && <motion.div key="reply" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} className="ar-bubble me">{cur!.probes.user.a}</motion.div>}
            {cur!.skipped && <span className="ar-adj minus" style={{ justifySelf: "end" }}>Skipped: counts against you</span>}
            {cur!.react && <div className={`ar-cut iv-react ${cur!.mood ?? "calm"}`}><b>{first(a.interviewer.name)}:</b> {cur!.react}</div>}
            {cur!.challenge?.a != null && chFrom && (
              <div className="ar-thread"><span className="ar-cut"><b>{first(chFrom.name)} asked you:</b> {cur!.challenge.q}</span><div className="ar-bubble me">{cur!.challenge.a}</div>{cur!.challenge.declined && <span className="ar-adj minus">Skipped: counts against you</span>}</div>
            )}
            <AnimatePresence>
              {rivals.slice(0, shown).map((c, i) => {
                const p = cur!.probes?.[c.key];
                const ex = cur!.asks?.find((x) => x.to === c.key);
                const canAsk = phase === "review" && !ex && asksLeft > 0 && !pendingCh;
                return (
                  <motion.div key={c.key} initial={{ opacity: 0, x: -16, scale: 0.98 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={spring} className="ar-rival">
                    <Seat c={{ key: c.key, name: c.name, face: c.face }} speaking={speaker === c.key && !preparing} thinking={speaker === c.key && preparing} size={36} label={false} />
                    <div className="stack" style={{ gap: 6, minWidth: 0 }}>
                      <div className="ar-bubble" style={{ borderColor: `color-mix(in srgb, ${COLORS[c.key]} 35%, var(--line))` }}>
                        <b className="ar-who" style={{ color: COLORS[c.key] }}>{c.name}{c.persona?.vibe ? <span> · {c.persona.vibe}</span> : null}</b>{cur!.answers[c.key]}
                      </div>
                      {p && probeAt >= i && (
                        <div className="ar-thread">
                          <span className="ar-cut"><b>{first(a.interviewer.name)} cut in:</b> {p.q}</span>
                          <div className="ar-bubble">{p.a}</div>
                        </div>
                      )}
                      {ex && (
                        <div className="ar-thread">
                          <div className="ar-bubble me small">You asked: {ex.q}</div>
                          <div className="ar-bubble">{ex.a}</div>
                        </div>
                      )}
                      {asking?.key === c.key ? (
                        <form className="ar-ask" onSubmit={(e) => { e.preventDefault(); void askRival(); }}>
                          <label className="sr-only" htmlFor={`ask-${c.key}`}>Your question for {c.name}</label>
                          <input id={`ask-${c.key}`} className="input" autoFocus maxLength={300} value={asking.text} disabled={asking.busy}
                            placeholder={`Ask ${first(c.name)} one short question`} onChange={(e) => setAsking({ ...asking, text: e.target.value })} />
                          <Button size="sm" variant="primary" type="submit" disabled={!asking.busy && asking.text.trim().length < 5} {...busy(asking.busy)}>{asking.busy ? <Working label={retrying || `${first(c.name)} is thinking…`} /> : "Ask"}</Button>
                          <Button size="sm" variant="ghost" onClick={() => setAsking(null)} disabled={asking.busy}>Cancel</Button>
                        </form>
                      ) : canAsk && !asking ? (
                        <Button size="sm" variant="ghost" className="ar-askbtn" onClick={() => { cut.current(); setErr(""); setAsking({ key: c.key, text: "", busy: false }); }}>
                          <Icon name="chat" size={14} />Ask {first(c.name)} a question
                        </Button>
                      ) : null}
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
            {cur!.peer && peerShown && (() => {
              const pe = cur!.peer!; const f = rivals.find((r) => r.key === pe.from); const t = rivals.find((r) => r.key === pe.to);
              return f && t ? (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="ar-thread" aria-label={`${f.name} questions ${t.name}`}>
                  <span className="ar-cut peer"><b>{first(f.name)} asks {first(t.name)}:</b> {pe.q}</span>
                  <div className="ar-bubble"><b className="ar-who" style={{ color: COLORS[t.key] }}>{t.name}</b>{pe.a}</div>
                </motion.div>
              ) : null;
            })()}
            {ch && chFrom && ch.status === "running" && <div className="ar-cut"><Working label={`${first(chFrom.name)} wants to ask you something…`} /></div>}
            {ch && chFrom && ch.status === "ready" && ch.a == null && (
              <motion.form initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="ar-challenge" onSubmit={(e) => { e.preventDefault(); void sendReply(false); }}>
                <b>{chFrom.name} turns to you:</b>
                <p className="small" style={{ color: "var(--ink)" }}>&ldquo;{ch.q}&rdquo;</p>
                <label className="sr-only" htmlFor="ch-reply">Your reply to {chFrom.name}</label>
                <textarea id="ch-reply" className="textarea" rows={3} maxLength={800} value={reply.text} disabled={reply.busy} aria-keyshortcuts="Control+Enter Meta+Enter"
                  onKeyDown={ctrlEnter(() => { if (reply.text.trim().split(/\s+/).length >= 2) void sendReply(false); })} onChange={(e) => { setReply({ ...reply, text: e.target.value }); if (speaker === chFrom.key) cut.current(); }} placeholder="Reply calmly. The panel hears this too." />
                {confirmSkip && <p className="ar-warn" role="alert"><Icon name="alert" size={16} />Skipping sends &ldquo;I&apos;m not sure&rdquo; for you, and the panel counts it against you.</p>}
                <div className="row">
                  <Button size="sm" variant="primary" type="submit" disabled={!reply.busy && reply.text.trim().split(/\s+/).length < 2} {...busy(reply.busy)}>{reply.busy ? <Working label={retrying || "Sending…"} /> : "Reply"}</Button>
                  <Button size="sm" variant={confirmSkip ? "danger" : "ghost"} onClick={() => sendReply(true)} disabled={reply.busy}>{confirmSkip ? "Skip anyway" : "Skip this question"}</Button>
                  {confirmSkip && <Button size="sm" onClick={() => setConfirmSkip(false)} disabled={reply.busy}><Icon name="pen" size={14} />Answer instead</Button>}
                  <span className="tiny"><kbd className="iv-kbd">{mod}</kbd> + <kbd className="iv-kbd">Enter</kbd> to reply</span>
                </div>
              </motion.form>
            )}
          </div>
          {voiceNote}
          <div className="row ar-talk-foot">
            {phase === "playback" ? (
              <>
                <Button size="sm" onClick={skipOne}><Icon name="arrow" size={14} />Skip this answer</Button>
                <Button size="sm" variant="ghost" onClick={skipAll}>Skip to the end of the round</Button>
              </>
            ) : (
              <>
                <Button variant="primary" disabled={!!pendingCh || !!asking?.busy} onClick={() => { cut.current(); setAsking(null); setReview(-1); if (last) void judge(); else setPhase("idle"); }}>
                  {last ? <>See the panel&apos;s verdict<Icon name="arrow" /></> : <>Next question<Icon name="arrow" /></>}
                </Button>
                <span className="small">{pendingCh ? "Answer the question first, or skip it." : asksLeft > 0 ? `You can question each rival once a round · ${asksLeft} question${asksLeft === 1 ? "" : "s"} left` : "No questions left for the rivals."}</span>
              </>
            )}
          </div>
          {err && <p className="err" role="alert">{err}</p>}
        </section>
      ) : phase === "judging" || a.status === "judging" ? (
        <section className="card stack" role="status" style={{ justifyItems: "center", alignContent: "center", textAlign: "center" }}>
          <Waveform active={phase === "judging"} bars={16} />
          <b className="h4">{phase === "judging" ? "The panel is deliberating…" : "The panel is ready to decide"}</b>
          {phase === "judging" ? <Working label={retrying || judgeLabel} /> : null}
          <p className="small">Scores are blind: the panel doesn&apos;t know which answer is yours.</p>
          {phase !== "judging" && <Button variant="primary" onClick={judge}>Get the result</Button>}
          {err && <p className="err" role="alert">{err}</p>}
        </section>
      ) : (
        <section className="card ar-talk" aria-label="Answer area">
          <div className="ar-talk-head">
            <b>{cutIn ? `Your reply to ${first(a.interviewer.name)}` : "Your answer"}</b>
            {mood && <span className="ar-mood-sm">{mood}</span>}
            <span className="tiny num" aria-hidden style={{ marginLeft: "auto" }}>{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}</span>
          </div>
          <div className="ar-log" ref={logRef}>
            {a.turn === 0 && !a.rounds.length && a.intro && (
              <div className={`ar-cut iv-react calm${intro ? " ar-live" : ""}`}><b>{first(a.interviewer.name)}:</b> {a.intro}</div>
            )}
            {cutIn && a.pending_answer?.text && <div className="ar-bubble me">{a.pending_answer.text}</div>}
            <AnimatePresence>
              {cutIn && (
                <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="ar-cut" role="status">
                  <b>{first(a.interviewer.name)} cuts in:</b> {cutIn} <span className="tiny">Reply below.</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {listening && <Waveform active tone="red" bars={28} />}
          <textarea className="textarea" aria-label={cutIn ? "Your reply" : "Your answer"} value={text} aria-keyshortcuts="Control+Enter Meta+Enter" onKeyDown={ctrlEnter(() => void send())} onChange={(e) => { setText(e.target.value); if (!listening) spokenRef.current.spoken = spokenRef.current.spoken && !!e.target.value; }}
            placeholder={speechSupported() ? "Tap the mic and answer out loud, or type here" : "Type your answer"} disabled={phase === "sending"} />
          <div className="row ar-talk-foot">
            {speechSupported() && (
              <Button variant={listening ? "danger" : "default"} onClick={mic} aria-pressed={listening} disabled={phase === "sending"}>
                <Icon name="mic" />{listening ? "Stop" : "Answer by voice"}{!listening && <span className="rec-badge">Recommended</span>}
              </Button>
            )}
            <Button variant="primary" onClick={() => send()} disabled={!text.trim() && phase !== "sending"} {...busy(phase === "sending")}>{phase === "sending" ? <Working label={retrying || sendLabel} /> : <><Icon name="send" />{failed ? "Send again" : cutIn ? "Send reply" : "Send answer"}</>}</Button>
            <Button onClick={() => send(true)} disabled={phase === "sending"} title="Sends an honest 'I don't know this one' as your answer. The panel counts it against you."><Icon name="skip" />Skip question</Button>
            {speaker === "interviewer" && <Button size="sm" variant="ghost" onClick={() => cut.current()}>Skip the reading</Button>}
          </div>
          <p className="tiny" style={{ margin: 0 }}><kbd className="iv-kbd">{mod}</kbd> + <kbd className="iv-kbd">Enter</kbd> sends your answer · Skip sends &ldquo;I don&apos;t know this one&rdquo; for you and counts against you.</p>
          {err && <p className="err" role="alert">{err}</p>}
        </section>
      )}
    </div>
  );
}
