"use client";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ApiError, getXray, NotReadyError } from "@/lib/api";
import { spring } from "@/lib/motion";
import type { AtsXray, XrayLine, XraySide } from "@/lib/types";
import { Button } from "../ui/Button";
import { Select, Working } from "../ui/Controls";
import { CountUp } from "../ui/CountUp";
import { Icon } from "../ui/Icon";

const tone = (s: number) => (s >= 85 ? "good" : s >= 70 ? "ok" : "bad");
const KIND_LABEL = { head: "section heading", lost: "heading lost in the other column", kw: "job keyword", contact: "contact detail", junk: "unreadable symbols" };

/** One parsed line: highlighted spans, and a ⇄ marker wherever text from another column was glued on. */
function Line({ l, i }: { l: XrayLine; i: number }) {
  const cuts = [...new Set([0, l.t.length, ...l.seams, ...l.spans.flatMap(([s, e]) => [s, e])])].filter((n) => n <= l.t.length).sort((a, b) => a - b);
  const out: ReactNode[] = [];
  for (let k = 0; k < cuts.length - 1; k++) {
    const [a, b] = [cuts[k], cuts[k + 1]];
    if (l.seams.includes(a)) out.push(<span key={`s${a}`} className="xr-seam" title="Jumped to the other column" aria-label="column jump">⇄</span>);
    const sp = l.spans.find(([s, e]) => s <= a && b <= e);
    const txt = l.t.slice(a, b);
    out.push(sp ? <span key={a} className={`xr-hl ${sp[2]}`} title={KIND_LABEL[sp[2]]}>{txt}</span> : <span key={a}>{txt}</span>);
  }
  return (
    <div className={`xr-ln${l.mixed ? " mixed" : ""}`} style={{ "--i": i } as CSSProperties}>
      <span className="xr-no" aria-hidden>{i + 1}</span><span className="xr-t">{out}</span>
    </div>
  );
}

function Ring({ score, play }: { score: number; play: boolean }) {
  return (
    <div className={`xr-ring ${tone(score)}`}>
      <svg viewBox="0 0 44 44" aria-hidden>
        <circle cx="22" cy="22" r="19" className="xr-ring-bg" />
        <motion.circle cx="22" cy="22" r="19" className="xr-ring-fg" pathLength={1} strokeDasharray="1"
          initial={{ strokeDashoffset: 1 }} animate={{ strokeDashoffset: play ? 1 - score / 100 : 1 }} transition={{ ...spring, duration: 1.1 }} />
      </svg>
      <span className="xr-ring-n">{play ? <CountUp to={score} /> : <span className="num">0</span>}<small>/100</small></span>
    </div>
  );
}

/** One side: raw text as the parser read it (scan line reveal), section chips, layout, keywords, points lost. */
function Pane({ side, title, after, play, step }: { side: XraySide; title: string; after?: boolean; play: boolean; step: number }) {
  const [ocr, setOcr] = useState(false);
  const n = side.lines.length;
  const blank = side.kind === "image" || side.kind === "scanned";
  const at = (line: number | null) => ({ "--d": `${(line ?? n) * step}ms` }) as CSSProperties;
  const chips: { label: string; line: number | null }[] = [...side.sections.map((s) => ({ label: s.name, line: s.line })),
    { label: "Email", line: side.contact.email }, { label: "Phone", line: side.contact.phone }];
  const lay = side.layout;
  return (
    <section className={`xr-pane${after ? " after" : ""}${play ? " play" : ""}`} aria-label={title}>
      <header className="xr-pane-head">
        <span className="xr-tag">{after ? "After" : "Before"}</span>
        <b>{title}</b>
        <span className={`pill ${tone(side.score) === "good" ? "have" : tone(side.score) === "ok" ? "miss" : "warn"} num`}>{side.score}/100</span>
      </header>
      <p className="tiny xr-file">{side.file} · {side.kind === "docx" ? "Word file" : side.kind === "image" ? "photo" : side.kind === "scanned" ? "scanned PDF" : `PDF, ${lay.pages} page${lay.pages > 1 ? "s" : ""}`}
        {side.kind === "pdf" && <> · {side.order === "across" ? "read straight across the page, line by line" : "read top to bottom"}</>}</p>

      <ul className="xr-chips" aria-label="What the system found">
        {chips.map((c) => (
          <li key={c.label} className={`xr-chip${c.line != null ? " found" : " missing"}`} style={at(c.line)}>
            <Icon name={c.line != null ? "check" : "x"} size={12} />{c.label}<span className="sr-only">{c.line != null ? " found" : " not found"}</span>
          </li>
        ))}
      </ul>

      <div className="xr-raw" role="region" aria-label={`Text the system read from ${title}`} tabIndex={0}>
        <div className="xr-scroll">
          {blank ? (
            <div className="xr-empty"><Icon name="file" size={22} /><b>No text at all</b><span className="tiny">{side.kind === "image" ? "A photo is just pixels to an ATS." : "The PDF holds a picture of the page, not text."}</span></div>
          ) : n ? side.lines.map((l, i) => <Line key={i} l={l} i={i} />) : <div className="xr-empty"><b>(nothing readable)</b></div>}
          {side.more_lines > 0 && <div className="xr-ln more tiny">… {side.more_lines} more lines</div>}
          <span className="xr-beam" aria-hidden />
        </div>
      </div>

      <div className="xr-layout">
        {side.kind === "pdf" && <span className={`pill ${lay.columns ? "warn" : "have"}`}>{lay.columns ? `Two columns · ${lay.merged} lines mixed` : "One column"}</span>}
        {lay.tables > 0 && <span className="pill warn">{lay.tables} table{lay.tables > 1 ? "s" : ""}</span>}
        {lay.images > 0 && <span className="pill miss">{lay.images} image{lay.images > 1 ? "s" : ""}</span>}
        {!blank && side.kind === "pdf" && !lay.tables && !lay.images && <span className="pill have">No tables or images</span>}
      </div>

      {side.keywords && (
        <div className="xr-kw">
          <span className="tiny"><b className="num">{side.keywords.matched.length}</b> of {side.keywords.matched.length + side.keywords.missing.length} job keywords found · <b className="num">{side.keywords.pct}%</b></span>
          <div className="xr-kw-bar" aria-hidden><motion.i initial={{ width: 0 }} animate={{ width: play ? `${side.keywords.pct}%` : 0 }} transition={spring} /></div>
          <ul className="xr-kw-list">
            {side.keywords.matched.map((k) => <li key={k} className="hit"><Icon name="check" size={11} />{side.keywords!.names[k] ?? k}</li>)}
            {side.keywords.missing.map((k) => <li key={k} className="miss">{side.keywords!.names[k] ?? k}<span className="sr-only"> missing</span></li>)}
          </ul>
        </div>
      )}

      <ul className="xr-lost" aria-label="Points lost">
        {side.lost.length === 0 && <li className="clean"><Icon name="check" size={14} /><span>Nothing lost: every check passed.</span></li>}
        {side.lost.map((x) => (
          <li key={x.what}><span className="xr-pts num">−{x.points}</span><span><b>{x.what}</b><span className="tiny">{x.why}</span></span></li>
        ))}
      </ul>

      {side.note && <p className="tiny xr-note"><Icon name="info" size={13} />{side.note}</p>}
      {side.ocr && (
        <div className="xr-ocr">
          <Button size="sm" variant="ghost" aria-expanded={ocr} onClick={() => setOcr((v) => !v)}><Icon name={ocr ? "up" : "down"} size={14} />{ocr ? "Hide" : "Show"} what JIA&apos;s OCR recovered</Button>
          {ocr && <pre className="xr-ocr-text">{side.ocr}</pre>}
        </div>
      )}
    </section>
  );
}

/** "How a hiring system reads your CV": the student's upload vs JIA's CV, parsed alike by JIA's code (no AI). */
export function AtsXrayPanel({ jobs, job, refresh }: { jobs: { id: string; title: string; company: string }[]; job: string; refresh: number }) {
  const [x, setX] = useState<AtsXray | null>(null);
  const [err, setErr] = useState("");
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(job);
  const [run, setRun] = useState(0);
  const [done, setDone] = useState(false);
  const [retry, setRetry] = useState(0);
  const box = useRef<HTMLElement>(null);
  const seen = useInView(box, { once: true, amount: 0.25 });
  const reduce = useReducedMotion();
  const first = useRef<string | null>(null);
  useEffect(() => { if (job) setPick(job); }, [job]);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setBusy(true); setErr("");
      getXray(pick)
        .then((r) => { if (!live) return; setX(r); if (!pick && r.job) setPick(r.job.id); })
        .catch((e) => { if (!live) return; if (e instanceof NotReadyError) setGone(true); else setErr(e instanceof ApiError ? e.message : "JIA's server didn't answer."); })
        .finally(() => { if (live) setBusy(false); });
    }, first.current !== pick ? 0 : 1200); // after edits, wait for the auto-save to settle; a new job answers at once
    first.current = pick;
    return () => { live = false; clearTimeout(t); };
  }, [pick, refresh, retry]);

  const longest = Math.max(x?.before?.lines.length ?? 0, x?.after.lines.length ?? 0, 1);
  const dur = reduce ? 0 : Math.min(2600, 600 + longest * 45);
  const play = seen && !!x;
  useEffect(() => {
    if (!play) return;
    setDone(false);
    const t = setTimeout(() => setDone(true), dur);
    return () => clearTimeout(t);
  }, [play, run, dur]);

  if (gone) return null;
  const step = dur / longest;
  const vars = { "--dur": `${dur}ms`, "--step": `${step}ms` } as CSSProperties;
  return (
    <section ref={box} id="ats-xray" className="card stack xr" aria-labelledby="xr-h" aria-busy={busy}>
      <div className="row spread xr-top">
        <div className="stack" style={{ gap: 2 }}>
          <h2 id="xr-h" className="card-title" style={{ margin: 0 }}><Icon name="sparkle" />How a hiring system reads your CV</h2>
          <p className="small" style={{ margin: 0 }}>JIA parses both files the way an applicant tracking system (ATS) does. Every point is computed by code, not guessed by AI.</p>
        </div>
        <div className="row tight xr-tools">
          {jobs.length > 0 && (
            <div style={{ minWidth: 220 }}>
              <Select compact label="Job keywords to check" placeholder="Job keywords…" value={pick} onChange={setPick}
                options={jobs.map((j) => ({ value: j.id, label: j.title, hint: j.company }))} />
            </div>
          )}
          {x && <Button size="sm" variant="ghost" onClick={() => setRun((v) => v + 1)} disabled={!play}><Icon name="reset" size={14} />Scan again</Button>}
        </div>
      </div>

      {err && !x && <div className="cv-alert" role="alert"><Icon name="alert" size={16} /><span>Couldn&apos;t run the X-ray. {err}</span><Button size="sm" onClick={() => setRetry((v) => v + 1)}><Icon name="reset" size={14} />Try again</Button></div>}
      {!x && !err && <div className="xr-wait"><Working label="Reading both files the way a hiring system does…" /></div>}

      {x && (
        <div key={run} className={`xr-body${done ? " done" : ""}`} style={vars}>
          <div className={`xr-hero${x.before ? "" : " solo"}`} aria-live="polite">
            {x.before && (
              <>
                <div className="xr-side"><Ring score={x.before.score} play={done} /><span className="small">Your upload</span></div>
                <div className="xr-delta">
                  <svg viewBox="0 0 120 20" aria-hidden><motion.path d="M4 10H112M104 3l8 7-8 7" pathLength={1} strokeDasharray="1" initial={{ strokeDashoffset: 1 }} animate={{ strokeDashoffset: done ? 0 : 1 }} transition={{ duration: reduce ? 0 : 0.6 }} /></svg>
                  <motion.b className={`num ${x.delta! > 0 ? "up" : x.delta! < 0 ? "down" : ""}`} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: done ? 1 : 0, scale: done ? 1 : 0.8 }} transition={spring}>
                    {x.delta! > 0 ? "+" : ""}{x.delta} points
                  </motion.b>
                  <span className="tiny">{x.job ? `checked against ${x.job.title}, ${x.job.company}` : "no job chosen: keywords not checked"}</span>
                </div>
              </>
            )}
            <div className="xr-side"><Ring score={x.after.score} play={done} /><span className="small">JIA&apos;s CV</span></div>
            {!x.before && <p className="small xr-reason"><Icon name="info" size={14} />{x.before_reason}</p>}
          </div>

          <div className={`xr-panes${x.before ? "" : " solo"}`}>
            {x.before && <Pane side={x.before} title="Your original upload" play={play} step={step} />}
            <Pane side={x.after} title="JIA's new CV" after play={play} step={step} />
          </div>

          <ul className="xr-legend tiny" aria-label="Highlight key">
            <li><span className="xr-hl head">Heading</span> found on its own line</li>
            {x.before?.layout.columns && <li><span className="xr-hl lost">Heading</span> glued to the other column</li>}
            {x.before?.layout.columns && <li><span className="xr-seam">⇄</span> jumped to the other column</li>}
            {x.job && <li><span className="xr-hl kw">Keyword</span> from the job</li>}
            <li><span className="xr-hl contact">Contact</span> detail</li>
          </ul>
        </div>
      )}
    </section>
  );
}
