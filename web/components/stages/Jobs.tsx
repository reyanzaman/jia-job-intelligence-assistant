"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { JobCard, Market } from "@/lib/types";
import { FitRing } from "../graphics/FitRing";
import { JobsArt } from "../graphics/StageArt";
import { Button } from "../ui/Button";
import { Check, NumberField, SearchSelect, Select } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { StageHead } from "../ui/StageHead";
import "@/app/styles/jobs.css";

type Sort = "chance" | "fit" | "distance" | "newest";
export const BATCH = 15;  // jobs per analysis batch (unlockd/v2.py BATCH)

// ISO 3166-1 alpha-2 codes; names come from the browser (Intl.DisplayNames), so no country-list dependency.
const ISO = ("AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ "
  + "DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP "
  + "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ "
  + "OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ "
  + "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW").split(" ");
let regions: Intl.DisplayNames | undefined, names: string[] | undefined;
const region = (code: string) => (regions ??= new Intl.DisplayNames(["en"], { type: "region" })).of(code) ?? code;
const allCountries = () => (names ??= [...new Set(ISO.map(region))].sort((a, b) => a.localeCompare(b)));
/** jobs.py stores English names ("Malaysia"), a short form ("Hong Kong") or now and then a code ("AU"): map each to its Intl name. */
const countryName = (c: string) => {
  if (!c || c === "Remote") return c;
  if (/^[A-Za-z]{2}$/.test(c)) return region(c.toUpperCase());
  const l = c.toLowerCase();
  return allCountries().find((n) => n.toLowerCase() === l || n.toLowerCase().startsWith(`${l} `)) ?? c;
};
const isRemote = (j: JobCard) => j.remote || j.country === "Remote";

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

/** What the listings themselves say, counted in code (unlockd/engine.market), drawn small; the official floors as chips. */
function MarketFacts({ m }: { m: Market }) {
  const p = m.pay;
  const most = Math.max(1, ...m.top_skills.map((s) => s.count));
  // Pay scale spans the stated range and both official floors, so the median can be read against them.
  const lo = Math.min(p.low ?? 500, 500), hi = Math.max(p.high ?? 800, 800) * 1.05;
  const at = (v = 0) => `${((v - lo) / (hi - lo)) * 100}%`;
  const fresh = m.dated ? m.fresh_14d / m.dated : 0;
  const C = 2 * Math.PI * 15;
  return (
    <section className="mk" aria-label="What these listings say">
      <div className="mk-head">
        <span className="section-label" style={{ margin: 0 }}>Across {m.listings} listings</span>
        <span className="mk-floors">
          <span className="tiny">Official floors:</span>
          <a className="rt-src" href={MYSIP} target="_blank" rel="noreferrer noopener" aria-label="MySIP internships: at least RM600 a month for degree, RM500 for diploma. HR Ministry via NST, 2024 (opens in a new tab)">
            <span className="rt-kind official">official</span>MySIP ≥ RM600<Icon name="ext" size={12} />
          </a>
          <a className="rt-src" href={GLC} target="_blank" rel="noreferrer noopener" aria-label="Government offices and GLCs: at least RM800 a month. Ministry of Finance, 2023 (opens in a new tab)">
            <span className="rt-kind official">official</span>GLC ≥ RM800<Icon name="ext" size={12} />
          </a>
        </span>
      </div>
      <div className="mk-grid">
        {m.top_skills.length > 0 && (
          <div className="mk-tile">
            <span className="mk-t"><Icon name="bars" size={15} />Most asked</span>
            <ul className="mk-bars">
              {m.top_skills.slice(0, 4).map((s, i) => (
                <li key={s.skill} aria-label={`${s.skill}: ${s.count} of ${m.listings} listings`}>
                  <span className="lbl">{s.skill}</span>
                  <span className="track" aria-hidden><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: s.count / most }} transition={stagger(i, 0.05)} /></span>
                  <b className="num">{s.count}</b>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mk-tile">
          <span className="mk-t"><Icon name="wallet" size={15} />Pay a month</span>
          {p.stated ? (
            <>
              <div className="mk-big"><b className="num">{rm(p.median)}</b><span className="tiny">median · {p.stated} state pay</span></div>
              <div className="mk-range" role="img" aria-label={`Stated pay ${rm(p.low)} to ${rm(p.high)} a month, median ${rm(p.median)}; official floors RM600 and RM800`}>
                <span className="band" style={{ left: at(p.low), width: `calc(${at(p.high)} - ${at(p.low)})` }} />
                <span className="floor" style={{ left: at(600) }} title="MySIP floor RM600" />
                <span className="floor" style={{ left: at(800) }} title="GLC floor RM800" />
                <span className="med" style={{ left: at(p.median) }} />
              </div>
              <div className="mk-axis tiny" aria-hidden><span>{p.low === p.high ? rm(p.low) : `${rm(p.low)}–${rm(p.high)}`} stated</span><span>┆ official floors</span></div>
            </>
          ) : <p className="small" style={{ margin: 0 }}>None of them state an allowance; ask before you accept.</p>}
        </div>
        {m.median_age_days != null && (
          <div className="mk-tile mk-fresh">
            <span className="mk-t"><Icon name="clock" size={15} />Freshness</span>
            <div className="row tight" style={{ flexWrap: "nowrap", gap: 12 }}>
              <svg viewBox="0 0 36 36" width="48" height="48" role="img" aria-label={`${m.fresh_14d} of ${m.dated} posted in the last 14 days`}>
                <circle cx="18" cy="18" r="15" fill="none" stroke="var(--bg-2)" strokeWidth="5" />
                <motion.circle cx="18" cy="18" r="15" fill="none" stroke="var(--mint)" strokeWidth="5" strokeLinecap="round" transform="rotate(-90 18 18)"
                  strokeDasharray={C} initial={{ strokeDashoffset: C }} animate={{ strokeDashoffset: C * (1 - fresh) }} transition={{ ...spring, duration: 0.9 }} />
                <text x="18" y="21" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--ink)">{Math.round(fresh * 100)}%</text>
              </svg>
              <span className="small"><b className="num" style={{ color: "var(--ink)" }}>{m.fresh_14d} of {m.dated}</b> in 14 days<br />
                <span className="tiny">median {m.median_age_days} days old</span></span>
            </div>
          </div>
        )}
      </div>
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

/** Why this card scores what it does, for the active sort: skill fit (student vs requirements) or chance (fit + listing odds). */
function Reasons({ job, mode }: { job: JobCard; mode: "fit" | "chance" }) {
  const items = ((mode === "fit" ? job.fit_why : job.chance_why) ?? []).filter((w) => !w.text.startsWith("Skill fit ")); // the ring shows it
  if (!items.length) return null;
  return (
    <ul className="why" aria-label={mode === "fit" ? "Why this skill fit" : "Why this chance"}>
      {items.slice(0, 4).map((w) => (
        <li key={w.text} data-good={w.good}><span aria-hidden>{w.good ? "+" : "−"}</span><span className="sr-only">{w.good ? "Helps: " : "Hurts: "}</span>{w.text}</li>
      ))}
    </ul>
  );
}

function Card({ job, on, toggle, i, mode }: { job: JobCard; on: boolean; toggle: () => void; i: number; mode: "fit" | "chance" }) {
  const fit = job.skill_fit ?? Math.round(job.fit * 100);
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
        <div className="metric">
          <FitRing value={fit / 100} size={48} label={`Skill fit ${fit} out of 100`} />
          <span className="tiny">Skill fit</span>
        </div>
        <div className="metric">
          <div className="row tight"><b className="h4 num">{job.chance}%</b><span className="band" data-b={job.band}>{job.band}</span></div>
          <span className="tiny">Callback chance</span>
        </div>
      </div>
      <Reasons job={job} mode={mode} />
      <Pills items={job.have} kind="have" />
      <Pills items={job.missing} kind="miss" />
      {[...job.scam_flags.map((f) => `Possible scam: ${f}`), ...job.stops.filter((s) => !s.startsWith("Possible scam"))].map((w) => (
        <div key={w} className="warn" role="note"><Icon name="alert" size={14} />{w}</div>
      ))}
      <div className="job-foot tiny">
        <span className="src">{job.source}</span>
        {job.url && <a href={job.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="row tight" style={{ minHeight: 32 }}>Listing<Icon name="ext" size={13} /></a>}
      </div>
    </motion.article>
  );
}

export function Jobs() {
  const { state, act, pending } = useJia();
  const jobs = useMemo(() => state?.jobs ?? [], [state?.jobs]);
  const [sel, setSel] = useState<Set<string>>(new Set([...(state?.selected ?? []), ...(state?.queue ?? [])]));
  const [top, setTop] = useState<number | null>(null);  // "Show top N" after every filter and the sort; empty = all
  const [remote, setRemote] = useState<"any" | "remote" | "onsite">("any");
  const [country, setCountry] = useState("all");
  const [sort, setSort] = useState<Sort>("chance");

  // Countries with listings first (with counts), then every other country; "Remote" mirrors the Remote toggle, never fights it.
  const countryOptions = useMemo(() => {
    const n = new Map<string, number>();
    jobs.forEach((j) => { const c = countryName(j.country); if (c && c !== "Remote") n.set(c, (n.get(c) ?? 0) + 1); });
    const jobsN = (k: number) => `${k} job${k === 1 ? "" : "s"}`;
    return [{ value: "all", label: "All countries", hint: jobsN(jobs.length) }, { value: "remote", label: "Remote", hint: jobsN(jobs.filter(isRemote).length) },
      ...[...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c, k]) => ({ value: c, label: c, hint: jobsN(k) })),
      ...allCountries().filter((c) => !n.has(c)).map((c) => ({ value: c, label: c }))];
  }, [jobs]);
  const pickCountry = (v: string) => { setCountry(v); if (v === "remote") setRemote("remote"); else if (country === "remote") setRemote("any"); };
  const pickRemote = (v: typeof remote) => { setRemote(v); if (v !== "remote" && country === "remote") setCountry("all"); };
  const shown = useMemo(() => {
    const out = jobs.filter((j) => (remote === "any" || (remote === "remote") === j.remote)
      && (country === "all" || (country === "remote" ? isRemote(j) : countryName(j.country) === country)));
    const fit = (j: JobCard) => j.skill_fit ?? j.fit * 100;
    // Two different scores: skill fit = you vs the requirements; chance = fit plus the listing's competition (chance.py).
    const key: Record<Sort, (j: JobCard) => number> = {
      chance: (j) => -j.chance * 1000 - fit(j), fit: (j) => -fit(j) * 1000 - j.chance, distance: (j) => j.remote ? 1e6 : j.distance_km ?? 1e5, newest: (j) => -(Date.parse(j.posted) || 0),
    };
    const sorted = [...out].sort((a, b) => key[sort](a) - key[sort](b));
    return top ? sorted.slice(0, top) : sorted;
  }, [jobs, top, remote, country, sort]);

  // First visit to this list: preselect the best 3 by chance (the default sort), once per job list, so a later
  // "deselect all" or reload never brings them back.
  useEffect(() => {
    if (!jobs.length || sel.size) return;
    const best = [...jobs].sort((a, b) => b.chance - a.chance || (b.skill_fit ?? b.fit * 100) - (a.skill_fit ?? a.fit * 100)).slice(0, 3).map((j) => j.id);
    const key = best.join("|");
    try { if (sessionStorage.getItem("jia-top3") === key) return; sessionStorage.setItem("jia-top3", key); } catch { /* storage blocked: preselect each visit */ }
    setSel(new Set(best));
  }, [jobs]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the list itself changes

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
        <StageHead eyebrow="Step 2 · Jobs" title="No matches yet" lead="Try a wider radius, more countries, or Remote OK." art={<JobsArt />} />
        <Button onClick={() => act(() => api.stage("brief"))}>Edit my brief</Button>
      </div>
    );
  }
  return (
    <div className="stack-lg">
      <StageHead eyebrow="Step 2 · Jobs" title={<>{jobs.length} job{jobs.length === 1 ? "" : "s"} matched for {firstName(state.profile.name) || "you"}</>}
        lead={<>{counts["Strong apply"] ? `${counts["Strong apply"]} strong matches. ` : ""}Percentages estimate a callback, not a promise.</>}
        art={<JobsArt />} />
      {state.market && state.market.listings > 0 && <MarketFacts m={state.market} />}
      <div className="toolbar" role="toolbar" aria-label="Filter and sort jobs">
        <div className="top-n">
          <label htmlFor="top-n" className="small">Show top</label>
          <NumberField id="top-n" label="Show top how many jobs (empty shows all)" value={top} onChange={(v) => setTop(v && v > 0 ? v : null)} min={1} max={jobs.length} placeholder="All" />
        </div>
        <Segmented label="Remote" value={remote} onChange={pickRemote} options={[{ value: "any", label: "Any" }, { value: "remote", label: "Remote" }, { value: "onsite", label: "On-site" }]} />
        <div className="tb-select"><SearchSelect compact label="Country" value={country} onChange={pickCountry} options={countryOptions}
          placeholder="Search countries" empty="No country matches" /></div>
        <div className="tb-select"><Select<Sort> compact label="Sort by" value={sort} onChange={setSort}
          options={[{ value: "chance", label: "Best chance" }, { value: "fit", label: "Best skill fit" }, { value: "distance", label: "Nearest" }, { value: "newest", label: "Newest" }]} /></div>
        <span className="tb-hint" style={{ marginLeft: "auto" }}><Icon name="sparkle" size={14} />Best results: about 3 at a time, each tailored</span>
        <Button size="sm" className="sel-all" onClick={selectAll} disabled={!shown.length}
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
          {shown.map((j, i) => <Card key={j.id} job={j} on={sel.has(j.id)} toggle={() => toggle(j.id)} i={i} mode={sort === "fit" ? "fit" : "chance"} />)}
        </AnimatePresence>
      </motion.div>
      {!shown.length && <p className="sub">No jobs match these filters.</p>}
      <AnimatePresence>
        {n > 0 && (
          <motion.div className="footer-bar" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={spring} role="region" aria-label="Selection">
            <span className="jb-bar-text" aria-live="polite">
              <span className="small"><b className="num" style={{ color: "var(--ink)" }}>{n}</b> selected{batches > 1 && <> · <b style={{ color: "var(--ink)" }}>batch {batchNo} of {batches}</b></>}</span>
              {queued > 0 && <span className="hint"><span className="t">JIA analyses {BATCH} at a time. {queued} more follow next.</span></span>}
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
