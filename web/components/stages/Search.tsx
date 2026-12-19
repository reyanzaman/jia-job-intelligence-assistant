"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { spring } from "@/lib/motion";
import { api } from "@/lib/api";
import { useJia } from "@/lib/store";
import type { JobCard, Profile, Step } from "@/lib/types";
import { Globe } from "../graphics/Globe";
import { JiaAvatar } from "../graphics/JiaAvatar";
import { Icon } from "../ui/Icon";
import { CountUp } from "../ui/CountUp";
import { Button } from "../ui/Button";
import { Working } from "../ui/Controls";
import "@/app/styles/jobs.css";

export function StepList({ steps }: { steps: Step[] }) {
  return (
    <ol className="steps" aria-label="What JIA did">
      <AnimatePresence initial={false}>
        {steps.map((s, i) => (
          <motion.li key={`${i}-${s.tool}`} layout initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={spring}>
            <span className={`ic ${s.state}`} aria-hidden>
              {s.state === "running" ? <span className="spin" /> : <Icon name={s.state === "done" ? "check" : "alert"} size={15} />}
            </span>
            <span>
              <b>{s.label}</b>
              <span className="sr-only">: {s.state}</span>
              {s.summary && <span className="s" style={{ display: "block" }}>{s.summary}</span>}
            </span>
          </motion.li>
        ))}
      </AnimatePresence>
    </ol>
  );
}

/** Listing counts reported so far, read from step summaries like "23 live listings" or "Up to date (23 listings, …)". */
const count = (s: Step) => (s.state === "done" ? +(s.summary.match(/(\d+)\s+(?:live\s+)?listings/)?.[1] ?? 0) : 0);
const found = (steps: Step[]) => steps.reduce((n, s) => n + count(s), 0);

// The sources v2._fetch_all asks, in its order: used to show what's still to come. If the server's labels ever
// differ from this plan, the list falls back to the server's own steps only.
const ADZUNA = new Set(["Singapore", "United Kingdom", "United States", "Australia", "India", "Canada", "Germany", "Netherlands", "New Zealand", "France", "Spain", "South Africa"]);
const EUROPE = new Set(["Germany", "Netherlands", "France", "Spain", "Ireland"]);
function planned(p: Profile): string[] {
  const cs = (p.countries?.length ? p.countries : ["Malaysia"]).slice(0, 3);
  const srcs = [...cs.map((c) => `Google Jobs · ${c}`), ...cs.map((c) => `Indeed · ${c}`), ...cs.filter((c) => ADZUNA.has(c)).map((c) => `Adzuna · ${c}`),
    ...(p.remote_ok !== false || p.anywhere ? ["Remotive (remote, worldwide)"] : []),
    ...(p.anywhere || (p.countries ?? []).some((c) => EUROPE.has(c)) ? ["Arbeitnow (Europe)"] : [])];
  return (p.roles ?? []).flatMap((r) => srcs.map((s) => `Searching ${s} for “${r}”`));
}

// Boards Google Jobs (via JSearch) has actually returned listings from in JIA's own job store (unlockd.db `source`),
// shown until this search's listings arrive; then the strip shows the real publishers of these listings instead.
const VIA_GOOGLE = ["LinkedIn", "Jooble", "JobLeads", "Talent.com"];
const VIA_GOOGLE_LOCAL: Record<string, string[]> = { Malaysia: ["JobStreet", "Hiredly", "Maukerja", "Foundit"], Singapore: ["MyCareersFuture", "Careers@Gov", "JobStreet"] };
/** "Google Jobs via JSearch (LinkedIn Singapore)" → "LinkedIn Singapore"; "Indeed" → "Indeed". */
const publisher = (src: string) => src.match(/\(([^()]+)\)$/)?.[1]?.trim() || src.replace(/ via JSearch$/, "").trim();
function boards(jobs: JobCard[], p: Profile, plan: string[]) {
  const n = new Map<string, number>();
  jobs.forEach((j) => { const b = publisher(j.source || ""); if (b && b !== "?") n.set(b, (n.get(b) ?? 0) + 1); });
  if (n.size) return { live: true, list: [...n].sort((a, b) => b[1] - a[1]).map(([b]) => b) };
  const direct = [...new Set(plan.map((l) => l.match(SRC)?.[1]?.split(" ·")[0].replace(/ \(.+\)$/, "") ?? ""))].filter((b) => b && b !== "Google Jobs");
  const local = (p.countries?.length ? p.countries : ["Malaysia"]).flatMap((c) => VIA_GOOGLE_LOCAL[c] ?? []);
  return { live: false, list: [...new Set([...local, ...VIA_GOOGLE, ...direct, "Company career sites"])] };
}

const SRC = /^Searching (.+?) for “(.+)”$/;
const where = (src: string) => src.replace(" · ", " in ");

/** One plain sentence about a real step: what JIA is doing, or what it just found. */
function say(s: Step, skills: number, n: number): string {
  const m = s.label.match(SRC);
  if (m) {
    const [, src, role] = m;
    if (s.state === "running") return `Checking ${where(src)} for “${role}”…`;
    if (s.state === "done") {
      const k = s.summary.match(/\d+/)?.[0];
      if (!k) return `${where(src)} was skipped for now, so JIA uses its saved listings`;
      return /^up to date/i.test(s.summary) ? `${where(src)}: ${k} listings, already fresh` : `Found ${k} listings on ${where(src)}`;
    }
    return `${where(src)} didn't answer, so JIA uses its saved listings`;
  }
  if (s.tool === "match") {
    return s.state === "running" ? `Checking distance and scoring ${n} listings against your ${skills} skills…` : `Done: ${s.summary}`;
  }
  if (s.state === "error") return s.summary || s.label;
  return s.state === "running" ? `${s.label}…` : s.summary ? `${s.label}: ${s.summary}` : s.label;
}

/** Shows each narration line for at least `ms`, so the line (and the screen reader) never races; skips ahead if far behind. */
function useNarration(lines: { key: string; text: string }[], ms = 1400) {
  const [i, setI] = useState(0);
  const last = lines.length - 1;
  useEffect(() => {
    if (i > last) { setI(Math.max(0, last)); return; }
    if (i === last) return;
    const t = setTimeout(() => setI((x) => Math.max(x + 1, last - 2)), ms);
    return () => clearTimeout(t);
  }, [i, last, ms]);
  const k = Math.max(0, Math.min(i, last));
  return { cur: lines[k], past: lines.slice(Math.max(0, k - 2), k).reverse() };
}

/** A search that ends sooner than this (cached results) stays on screen until then, so its lines can be read (app/page.tsx). */
export const MIN_SEARCH_MS = 7000;
/** Window event that skips the rest of that wait. */
export const SKIP_SEARCH = "jia:skip-search";

type Row = { key: string; src: string; role?: string; state: "todo" | "doing" | "done" | "error"; res: string };

/** Step 2: one screen. The globe fills with pins, a live line says what JIA is doing, and the list shows every source. */
export function Search() {
  const { state, act, go, pending } = useJia();
  const reduce = useReducedMotion();
  const [retrying, setRetrying] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const steps = state?.steps ?? [];
  const p = state?.profile;
  const skills = p?.skills.length ?? 0;
  const n = state?.jobs.length || found(steps);
  const place = p?.anywhere ? "anywhere" : p?.location?.label;
  const failed = !!state && !state.busy && steps.some((s) => s.tool === "error");
  const ready = state?.stage === "jobs";  // results are in; page.tsx keeps this screen up a moment longer

  // Narration: a line when each step starts and when it ends, all from the server's real steps.
  const lines = [{ key: "start", text: `Starting the search${place ? ` around ${place}` : ""}…` }];
  steps.forEach((s, i) => {
    lines.push({ key: `${i}-run`, text: say({ ...s, state: "running" }, skills, found(steps.slice(0, i))) });
    if (s.state !== "running") lines.push({ key: `${i}-${s.state}`, text: say(s, skills, found(steps.slice(0, i))) });
  });
  const { cur, past } = useNarration(lines);

  // Rows: the planned sources (still to come = todo), filled in by the live steps.
  const plan = p ? planned(p) : [];
  const live = steps.filter((s) => s.tool === "search");
  const onPlan = live.every((s) => plan.includes(s.label));
  const labels = onPlan ? plan : live.map((s) => s.label);
  const used = new Set<Step>();
  const rows: Row[] = labels.map((label, i) => {
    const s = live.find((x) => x.label === label && !used.has(x));
    if (s) used.add(s);
    const m = label.match(SRC);
    const st: Row["state"] = !s ? "todo" : s.state === "done" ? "done" : s.state === "running" ? "doing" : "error";
    const k = s ? s.summary.match(/\d+/)?.[0] : "";
    const res = st === "doing" ? "checking…" : st === "error" ? "saved listings" : st === "done" ? (!k ? "saved listings" : /^up to date/i.test(s!.summary) ? `${k} saved` : `${k} new`) : "";
    return { key: `${i}-${label}`, src: m?.[1] ?? label, role: m?.[2], state: st, res };
  });
  const match = steps.find((s) => s.tool === "match");
  rows.push({ key: "match", src: "Scoring every listing", role: `against your ${skills} skills, in code`,
    state: match ? (match.state === "done" ? "done" : match.state === "running" ? "doing" : "error") : "todo",
    res: match?.state === "done" ? (match.summary.match(/^\d+/)?.[0] ?? "") + " in scope" : match ? "scoring…" : "" });
  for (const s of steps.filter((x) => x.tool !== "search" && x.tool !== "match")) {
    rows.push({ key: `x-${s.label}`, src: s.label, state: s.state === "done" ? "done" : s.state === "running" ? "doing" : "error", res: "" });
  }
  const done = rows.filter((r) => r.state === "done" || r.state === "error").length;
  const sources = rows.length - 1;
  const checked = rows.filter((r) => r.key !== "match" && (r.state === "done" || r.state === "error")).length;
  const doing = rows.findIndex((r) => r.state === "doing");

  // Keep the source being checked in view inside the list (the page itself never scrolls).
  useEffect(() => {
    const ol = list.current, li = ol?.children[doing] as HTMLElement | undefined;
    if (ol && li) ol.scrollTo({ top: li.offsetTop - ol.clientHeight / 2 + li.offsetHeight / 2, behavior: reduce ? "auto" : "smooth" });
  }, [doing, reduce]);

  if (!state || !p) return null;
  const pins: JobCard[] = state.jobs.length ? state.jobs
    : Array.from({ length: Math.min(40, n) }, (_, i) => ({ id: `p${i}`, remote: i % 5 === 4 }) as JobCard);
  const retry = async () => { setRetrying(true); await act(() => api.search([])); setRetrying(false); };
  const bd = boards(state.jobs, p, plan);
  const enter = reduce ? { opacity: 0 } : { opacity: 0, clipPath: "inset(0 100% 0 0)" };
  const shown = reduce ? { opacity: 1 } : { opacity: 1, clipPath: "inset(0 0% 0 0)" };

  return (
    <section className="srch" aria-labelledby="srch-h">
      <div className="srch-vis">
        <div className="srch-globe"><Globe jobs={pins} center={p.location} size={320} count={n} /></div>
        <div className="srch-stats">
          <div><b><CountUp to={n} /></b><small>listings found</small></div>
          <div><b className="num">{checked}/{sources}</b><small>sources checked</small></div>
          <div><b><CountUp to={skills} /></b><small>skills to match</small></div>
        </div>
      </div>

      <div className="srch-side">
        <div className="stack" style={{ gap: 6 }}>
          <span className="eyebrow">Step 2 · Search</span>
          <h1 id="srch-h">{failed ? "The search hit a problem" : ready ? "Search done" : "Searching live job boards for you"}</h1>
        </div>

        <div className="srch-narr">
          <JiaAvatar mood={failed ? "idle" : "thinking"} size={40} />
          <div>
            <div className="srch-line" role="status" aria-live="polite" aria-atomic="true">
              <AnimatePresence mode="wait" initial={false}>
                <motion.p key={cur.key} initial={enter} animate={shown} exit={{ opacity: 0 }}
                  transition={{ duration: reduce ? 0.15 : 0.45, ease: [0.2, 0.8, 0.2, 1] }}>{cur.text}</motion.p>
              </AnimatePresence>
              {!failed && <span className="srch-caret" aria-hidden />}
            </div>
            {past.length > 0 && (
              <ul className="srch-past" aria-hidden>
                {past.map((l, i) => <li key={l.key} style={{ opacity: 1 - i * 0.35 }}>{l.text}</li>)}
              </ul>
            )}
          </div>
        </div>

        <div className="srch-prog">
          <div className="track" aria-hidden><motion.i animate={{ width: `${Math.max(4, (done / Math.max(1, rows.length)) * 100)}%` }} transition={{ type: "spring", bounce: 0, duration: 0.6 }} /></div>
          <small><span>{done} of {rows.length} steps</span><span>{place ? `Around ${place}` : ""}{p.remote_ok ? " · remote too" : ""}</span></small>
          <div className="srch-boards" role="group" aria-label={bd.live ? "Boards these listings came from" : "Boards this search covers"}>
            <span className="tiny">{bd.live ? `From ${bd.list.length} board${bd.list.length === 1 ? "" : "s"}:` : "Covers:"}</span>
            {bd.list.slice(0, 10).map((b, i) => (
              <motion.span key={b} className="pill neutral" initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reduce ? 0 : i * 0.05 }}>{b}</motion.span>
            ))}
            {bd.list.length > 10 && <span className="pill neutral">+{bd.list.length - 10} more</span>}
          </div>
        </div>

        <ol className="srch-steps" ref={list} aria-label="Sources JIA checks">
          {rows.map((r) => (
            <li key={r.key} className={r.state}>
              <span className="dot" aria-hidden>
                {r.state === "done" ? <Icon name="check" size={13} /> : r.state === "error" ? <Icon name="alert" size={13} /> : r.state === "doing" ? <span className="spin" /> : null}
              </span>
              <span className="lbl"><b style={{ fontWeight: 600 }}>{r.src}</b>{r.role && <span className="small"> · {r.role}</span>}</span>
              <span className="res">{r.res}<span className="sr-only"> ({r.state === "todo" ? "waiting" : r.state === "doing" ? "in progress" : r.state === "error" ? "unavailable" : "done"})</span></span>
            </li>
          ))}
        </ol>

        {failed ? (
          <div className="row">
            <Button variant="primary" onClick={retry} disabled={pending}>{retrying ? <Working label="Restarting the search…" /> : "Try the search again"}</Button>
            <Button onClick={() => go("brief")}>Edit my brief</Button>
          </div>
        ) : ready ? (
          <div className="row">
            <Button variant="primary" onClick={() => dispatchEvent(new Event(SKIP_SEARCH))}>Show the {state.jobs.length} jobs<Icon name="arrow" /></Button>
          </div>
        ) : (
          <p className="srch-foot">Google Jobs gathers listings from many boards and career sites at once. A board that doesn&apos;t answer falls back to saved listings. Scoring is done in code, not by AI.</p>
        )}
      </div>
    </section>
  );
}
