"use client";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { usePip } from "@/lib/store";
import type { JobCard, Market } from "@/lib/types";
import { FitRing } from "../graphics/FitRing";
import { JobsArt } from "../graphics/StageArt";
import { Button } from "../ui/Button";
import { Check, NumberField, Select } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { StageHead } from "../ui/StageHead";
import "@/app/styles/jobs.css";

type Sort = "chance" | "fit" | "distance" | "newest";
export const BATCH = 15;  // jobs per analysis batch (unlockd/v2.py BATCH)

export function Logo({ job, size = 48 }: { job: Pick<JobCard, "logo" | "company">; size?: number }) {
  const [bad, setBad] = useState(false);
  const hue = [...(job.company || "?")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <span className="logo" style={{ width: size, height: size, background: job.logo && !bad ? "#fff" : `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 40) % 360} 65% 42%))` }} aria-hidden>
      {job.logo && !bad ? <img src={job.logo} alt="" onError={() => setBad(true)} loading="lazy" referrerPolicy="no-referrer" /> : (job.company || "?").trim()[0]?.toUpperCase()}
    </span>
  );
}

/** "Aina" from the CV name, or "" (then the copy simply drops the name). */
export const firstName = (name?: string) => { const f = (name ?? "").trim().split(/\s+/)[0] ?? ""; return /^[\p{L}'-]{2,}$/u.test(f) ? f : ""; };

const MYSIP = "https://www.nst.com.my/amp/business/home/2024/03/1028999/hr-ministry-empowers-young-talents-four-internship-incentives";
const GLC = "https://mof.gov.my/portal/en/news/press-citations/glcs-gov-t-offices-to-pay-minimum-rm800-in-apprenticeship-allowance-anwar";
const rm = (n?: number) => `RM${(n ?? 0).toLocaleString()}`;

/** What the listings themselves say, counted in code (unlockd/engine.market), plus the official allowance floor for context. */
function MarketFacts({ m }: { m: Market }) {
  const p = m.pay;
  return (
    <section className="mk" aria-label="What these listings say">
      <span className="section-label" style={{ margin: 0 }}>From the {m.listings} listings in your search</span>
      <ul className="mk-list small">
        {m.top_skills.length > 0 && <li><b>Most asked:</b> {m.top_skills.map((s) => `${s.skill} (${s.count})`).join(", ")}</li>}
        <li><b>Pay:</b> {p.stated
          ? <>{p.stated} of {m.listings} state an allowance, {p.low === p.high ? rm(p.low) : `${rm(p.low)}–${rm(p.high)}`} a month (median {rm(p.median)}).</>
          : <>none of them state an allowance; ask before you accept.</>}</li>
        {m.median_age_days != null && <li><b>Freshness:</b> {m.fresh_14d} of {m.dated} posted in the last 14 days; median age {m.median_age_days} days. Older posts are more likely filled.</li>}
      </ul>
      <span className="tiny">For context, official floors in Malaysia:</span>
      <a className="rt-src" href={MYSIP} target="_blank" rel="noreferrer noopener">
        <span className="rt-kind official">official</span>MySIP internships: at least RM600 a month (degree), RM500 (diploma). HR Ministry via NST, 2024<Icon name="ext" size={12} />
      </a>
      <a className="rt-src" href={GLC} target="_blank" rel="noreferrer noopener">
        <span className="rt-kind official">official</span>Government offices and GLCs: at least RM800 a month. Ministry of Finance, 2023<Icon name="ext" size={12} />
      </a>
    </section>
  );
}

const Pills = ({ items, kind, max = 4 }: { items: string[]; kind: "have" | "miss"; max?: number }) =>
  items.length ? (
    <div className="chips" style={{ gap: 4 }}>
      {items.slice(0, max).map((s) => <span key={s} className={`pill ${kind}`}>{kind === "have" ? "✓" : "+"} {s}</span>)}
      {items.length > max && <span className="pill neutral">+{items.length - max}</span>}
    </div>
  ) : null;

function Card({ job, on, toggle, i }: { job: JobCard; on: boolean; toggle: () => void; i: number }) {
  const facts = [job.location, job.distance_km != null && !job.remote ? `${Math.round(job.distance_km)} km away` : "", job.remote ? "Remote" : "", job.salary, job.posted && `Posted ${job.posted}`].filter(Boolean);
  return (
    <motion.article layout layoutId={`job-${job.id}`} className={`card job ${on ? "on" : ""}`} onClick={toggle}
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={stagger(i, 0.03)}
      aria-label={`${job.title} at ${job.company}`}>
      <span className="cb"><Check checked={on} onChange={toggle} label={`Select ${job.title} at ${job.company}`} hideLabel /></span>
      <div className="job-top" style={{ paddingRight: 36 }}>
        <Logo job={job} />
        <div style={{ minWidth: 0 }}>
          <h3>{job.title}</h3>
          <div className="co">{job.company}</div>
        </div>
      </div>
      <div className="facts">{facts.map((f) => <span key={String(f)}>{f}</span>)}</div>
      <div className="metrics">
        <FitRing value={job.fit} />
        <div className="stack" style={{ gap: 4 }}>
          <div className="row tight"><b className="h4 num">{job.chance}%</b><span className="band" data-b={job.band}>{job.band}</span></div>
          <span className="tiny">estimated interview-callback chance</span>
        </div>
      </div>
      <Pills items={job.have} kind="have" />
      <Pills items={job.missing} kind="miss" />
      {[...job.scam_flags.map((f) => `Possible scam: ${f}`), ...job.stops.filter((s) => !s.startsWith("Possible scam"))].map((w) => (
        <div key={w} className="warn" role="note"><Icon name="alert" size={14} />{w}</div>
      ))}
      <div className="row spread tiny">
        <span>{job.source}</span>
        {job.url && <a href={job.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="row tight" style={{ minHeight: 32 }}>Listing<Icon name="ext" size={13} /></a>}
      </div>
    </motion.article>
  );
}

export function Jobs() {
  const { state, act, pending } = usePip();
  const jobs = useMemo(() => state?.jobs ?? [], [state?.jobs]);
  const [sel, setSel] = useState<Set<string>>(new Set([...(state?.selected ?? []), ...(state?.queue ?? [])]));
  const [top, setTop] = useState<number | null>(null);  // "Show top N" after every filter and the sort; empty = all
  const [remote, setRemote] = useState<"any" | "remote" | "onsite">("any");
  const [country, setCountry] = useState("all");
  const [sort, setSort] = useState<Sort>("chance");

  const countries = useMemo(() => [...new Set(jobs.map((j) => j.country).filter(Boolean))].sort(), [jobs]);
  const shown = useMemo(() => {
    const out = jobs.filter((j) => (remote === "any" || (remote === "remote") === j.remote) && (country === "all" || j.country === country));
    const key: Record<Sort, (j: JobCard) => number> = {
      chance: (j) => -j.chance, fit: (j) => -j.fit, distance: (j) => j.remote ? 1e6 : j.distance_km ?? 1e5, newest: (j) => -(Date.parse(j.posted) || 0),
    };
    const sorted = [...out].sort((a, b) => key[sort](a) - key[sort](b));
    return top ? sorted.slice(0, top) : sorted;
  }, [jobs, top, remote, country, sort]);

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allShown = shown.length > 0 && shown.every((j) => sel.has(j.id));
  const someShown = !allShown && shown.some((j) => sel.has(j.id));
  const selectAll = () => setSel((s) => { const n = new Set(s); shown.forEach((j) => allShown ? n.delete(j.id) : n.add(j.id)); return n; });
  const n = sel.size;
  // Same batching as the server: analysed picks stay in, new picks fill the current batch of 15, the rest wait their turn.
  const done = new Set(state?.selected ?? []);
  const kept = [...sel].filter((id) => done.has(id)).length;
  const now = kept + Math.min(n - kept, BATCH - (kept % BATCH));
  const queued = n - now;
  const batchNo = Math.ceil(now / BATCH), batches = batchNo + Math.ceil(queued / BATCH);
  const [analysing, setAnalysing] = useState(false);
  const order = [...[...sel].filter((id) => done.has(id)), ...shown.map((j) => j.id).filter((id) => sel.has(id) && !done.has(id)), ...[...sel].filter((id) => !done.has(id))];
  const analyse = async () => { setAnalysing(true); await act(() => api.select([...new Set(order)])); setAnalysing(false); };
  const counts = useMemo(() => jobs.reduce<Record<string, number>>((m, j) => ({ ...m, [j.band]: (m[j.band] ?? 0) + 1 }), {}), [jobs]);

  if (!state) return null;
  if (!jobs.length) {
    return (
      <div className="stack-lg">
        <StageHead eyebrow="Step 2 · Jobs" title="No matches yet" lead="Pip didn't find listings for this brief. Try a wider radius, more countries, or Remote OK." art={<JobsArt />} />
        <Button onClick={() => act(() => api.stage("brief"))}>Edit my brief</Button>
      </div>
    );
  }
  return (
    <div className="stack-lg">
      <StageHead eyebrow="Step 2 · Jobs" title={<>{jobs.length} jobs, scored for {firstName(state.profile.name) || "you"}</>}
        lead={<>Pick the ones worth your time. {counts["Strong apply"] ? `${counts["Strong apply"]} are a strong match. ` : ""}Percentages are Pip&apos;s estimate of an interview callback, not a promise.</>}
        art={<JobsArt />} />
      {state.market && state.market.listings > 0 && <MarketFacts m={state.market} />}
      <div className="toolbar" role="toolbar" aria-label="Filter and sort jobs">
        <div className="top-n">
          <label htmlFor="top-n" className="small">Show top</label>
          <NumberField id="top-n" label="Show top how many jobs (empty shows all)" value={top} onChange={(v) => setTop(v && v > 0 ? v : null)} min={1} max={jobs.length} placeholder="All" />
        </div>
        <Segmented label="Remote" value={remote} onChange={setRemote} options={[{ value: "any", label: "Any" }, { value: "remote", label: "Remote" }, { value: "onsite", label: "On-site" }]} />
        {countries.length > 1 && (
          <div className="tb-select"><Select compact label="Country" value={country} onChange={setCountry}
            options={[{ value: "all", label: "All countries" }, ...countries.map((c) => ({ value: c, label: c }))]} /></div>
        )}
        <div className="tb-select"><Select<Sort> compact label="Sort by" value={sort} onChange={setSort}
          options={[{ value: "chance", label: "Best chance" }, { value: "fit", label: "Best skill fit" }, { value: "distance", label: "Nearest" }, { value: "newest", label: "Newest" }]} /></div>
        <Button size="sm" className="sel-all" onClick={selectAll} disabled={!shown.length} style={{ marginLeft: "auto" }}
          aria-pressed={allShown ? true : someShown ? "mixed" : false}>
          <span className="tri" aria-hidden>
            {allShown ? <svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              : someShown ? <svg viewBox="0 0 24 24"><path d="M6 12h12" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" /></svg> : null}
          </span>
          {allShown ? `Deselect all ${shown.length}` : `Select all ${shown.length}`}
        </Button>
      </div>
      <motion.div className="jobs" layout>
        <AnimatePresence mode="popLayout">
          {shown.map((j, i) => <Card key={j.id} job={j} on={sel.has(j.id)} toggle={() => toggle(j.id)} i={i} />)}
        </AnimatePresence>
      </motion.div>
      {!shown.length && <p className="sub">No jobs match these filters.</p>}
      <AnimatePresence>
        {n > 0 && (
          <motion.div className="footer-bar" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={spring} role="region" aria-label="Selection">
            <span className="jb-bar-text" aria-live="polite">
              <span className="small"><b className="num" style={{ color: "var(--ink)" }}>{n}</b> selected{batches > 1 && <> · <b style={{ color: "var(--ink)" }}>batch {batchNo} of {batches}</b></>}</span>
              {queued > 0
                ? <span className="hint">Pip analyses {BATCH} at a time for sharper results. {queued} more follow next.</span>
                : <span className="hint"><span className="pill brand">Recommended</span>Apply to about 3 at a time, each one tailored.</span>}
            </span>
            <Button variant="primary" onClick={analyse} disabled={pending} loading={analysing} loadingLabel={`Analysing ${now} job${now === 1 ? "" : "s"}…`}>
              {queued > 0 ? `Analyse first ${now}` : `Analyse ${now} job${now === 1 ? "" : "s"}`}<Icon name="arrow" />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
