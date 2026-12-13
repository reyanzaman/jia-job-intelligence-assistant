"use client";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { spring } from "@/lib/motion";
import type { CvRating, RatingMeasure } from "@/lib/types";
import { Button } from "../ui/Button";
import { Working } from "../ui/Controls";
import { Icon } from "../ui/Icon";

const VERDICT: Record<RatingMeasure["verdict"], [string, string]> = {
  ahead: ["Ahead of most", "have"], typical: ["Typical", "info"], behind: ["Behind most", "warn"],
  met: ["Meets benchmark", "have"], below: ["Below benchmark", "miss"], info: ["For context", "info"],
};
const TONE = { "Ahead of most": "ahead", Typical: "typical", "Behind most": "behind" } as const;

/** One measure: you vs the cited benchmark on a 0-1 bar (band = a target range, mark = a single benchmark line). */
function Bar({ m, i }: { m: RatingMeasure; i: number }) {
  if (m.you == null) return null;
  return (
    <div className="rt-bar" role="img" aria-label={`${m.label}: you ${m.value}${m.mark_label ? `; benchmark ${m.mark_label}` : ""}`}>
      {m.band && <span className="rt-band" style={{ left: `${m.band[0] * 100}%`, width: `${(m.band[1] - m.band[0]) * 100}%` }} />}
      <motion.i className={`rt-fill ${m.verdict}`} initial={{ width: 0 }} animate={{ width: `${m.you * 100}%` }} transition={{ ...spring, delay: 0.05 * i }} />
      {m.mark != null && <span className="rt-mark" style={{ left: `${m.mark * 100}%` }} />}
    </div>
  );
}

function Row({ m, i }: { m: RatingMeasure; i: number }) {
  const [label, tone] = VERDICT[m.verdict];
  return (
    <motion.li className="rt-row" layout="position" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ ...spring, delay: 0.03 * i }}>
      <div className="rt-head">
        <b>{m.label}</b>
        <span className="num rt-val">{m.value}</span>
        <span className={`pill ${tone}`}>{label}</span>
      </div>
      <Bar m={m} i={i} />
      {m.mark_label && <span className="tiny rt-legend"><span className="rt-key you" aria-hidden />You<span className="rt-key mark" aria-hidden />{m.mark_label}</span>}
      <p className="tiny rt-note">{m.note}</p>
      <a className="rt-src" href={m.source.url} target="_blank" rel="noreferrer noopener">
        <span className={`rt-kind ${m.source.kind.replace(" ", "-")}`}>{m.source.kind}</span>{m.source.name}<Icon name="ext" size={12} />
      </a>
    </motion.li>
  );
}

/** "How your CV compares": honest, code-computed, every figure cited. Peer measures say ahead/typical/behind;
 *  the rest have no peer data, so they say met/below the benchmark instead. */
export function CvRatingPanel({ rating, loading, error, onRetry }: { rating: CvRating | null; loading: boolean; error: string; onRetry: () => void }) {
  const [all, setAll] = useState(false);
  if (!rating) {
    return (
      <section className="card stack rt" aria-labelledby="rt-h" aria-busy={loading}>
        <h2 id="rt-h" className="card-title">How your CV compares</h2>
        {error ? (
          <div className="cv-alert" role="alert"><Icon name="alert" size={16} /><span>{error}</span><Button size="sm" onClick={onRetry}><Icon name="reset" size={14} />Try again</Button></div>
        ) : (
          <>
            <Working label="Measuring your CV against published hiring data…" />
            <div className="rt-skel" aria-hidden><i /><i /><i /></div>
          </>
        )}
      </section>
    );
  }
  const o = rating.overall;
  const first = rating.measures.filter((m) => m.peer || m.verdict === "below");
  const rest = rating.measures.filter((m) => !first.includes(m));
  const shown = all ? [...first, ...rest] : first;
  return (
    <section className="card stack rt" aria-labelledby="rt-h" aria-busy={loading}>
      <div className="row spread">
        <h2 id="rt-h" className="card-title">How your CV compares</h2>
        {loading && <Working label="Updating…" />}
      </div>
      <div className={`rt-overall ${TONE[o.label]}`}>
        <svg viewBox="0 0 44 44" width="64" height="64" aria-hidden>
          <circle cx="22" cy="22" r="18" className="rt-ring-bg" />
          <motion.circle cx="22" cy="22" r="18" className="rt-ring" pathLength={1} strokeDasharray="1"
            initial={{ strokeDashoffset: 1 }} animate={{ strokeDashoffset: 1 - (o.ahead + 0.5 * (o.of - o.ahead - o.behind)) / Math.max(1, o.of) }} transition={spring} />
        </svg>
        <div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.b key={o.label} className="rt-label" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>{o.label}</motion.b>
          </AnimatePresence>
          <p className="small">Ahead of most on <b className="num">{o.ahead}</b> of {o.of} measures with real peer data; meets <b className="num">{o.met}</b> of {o.benchmarks} published benchmarks.</p>
        </div>
      </div>
      {rating.fixes.length > 0 && (
        <div className="rt-fixes">
          <span className="section-label" style={{ margin: 0 }}>Do these first</span>
          <ol>{rating.fixes.map((f) => <li key={f}>{f}</li>)}</ol>
        </div>
      )}
      <ul className="rt-list">
        <AnimatePresence initial={false}>{shown.map((m, i) => <Row key={m.key} m={m} i={i} />)}</AnimatePresence>
      </ul>
      {rest.length > 0 && (
        <Button size="sm" variant="ghost" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          <Icon name={all ? "up" : "down"} size={14} />{all ? "Show fewer measures" : `Show ${rest.length} more measures`}
        </Button>
      )}
      {rating.context.length > 0 && (
        <ul className="rt-context">
          {rating.context.map((c) => (
            <li key={c.text}><span className="small">{c.text}</span>
              <a className="rt-src" href={c.source.url} target="_blank" rel="noreferrer noopener"><span className={`rt-kind ${c.source.kind.replace(" ", "-")}`}>{c.source.kind}</span>{c.source.name}<Icon name="ext" size={12} /></a></li>
          ))}
        </ul>
      )}
      <p className="tiny">Measured by Jia&apos;s code on the PDF this CV makes; no AI guesses. Where no peer data exists, Jia compares with the benchmark instead of inventing a percentile. Vendor studies are labelled as such.</p>
    </section>
  );
}
