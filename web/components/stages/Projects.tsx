"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { api, asState } from "@/lib/api";
import { stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Handbook as HandbookT, Project, RepoReport as RepoReportT, UnlockProject, VisualKind } from "@/lib/types";
import { FitRing } from "../graphics/FitRing";
import { PublishTick } from "../graphics/PublishTick";
import { UnlockMeter } from "../graphics/UnlockMeter";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { useCycle, Working } from "../ui/Controls";
import { Icon, type IconName } from "../ui/Icon";
import { Sheet } from "../ui/Sheet";
import { StageHead } from "../ui/StageHead";
import { Switch } from "../ui/Switch";

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "jia-project";

/** What a starter holds: the plan and empty files. JIA never writes the solution. */
const TREE = ["README.md", "data/", "src/", "tests/"];

function StarterSheet({ p, open, onClose, onDone }: { p: Project; open: boolean; onClose: () => void; onDone: () => void }) {
  const { act, notReady } = useJia();
  const [token, setToken] = useState("");
  const [repo, setRepo] = useState(slug(p.title));
  const [priv, setPriv] = useState(false);
  const [busy, setBusy] = useState<"" | "zip" | "repo">("");
  const [err, setErr] = useState("");
  const label = useCycle(["Checking your GitHub token…", `Creating ${repo}…`, "Adding the README plan…", "Adding empty files with TODOs…"], busy === "repo", 2400);
  const close = () => { setToken(""); setErr(""); onClose(); }; // never keep the token around
  const zip = async () => {
    setBusy("zip"); setErr("");
    const b = await act(() => api.starterZip(p.id), { onError: (m) => setErr(m) });
    if (b) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = `${slug(p.title)}-starter.zip`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      await act(() => api.state(), { quiet: true }); // the card moves to "building"
      close(); onDone();
    }
    setBusy("");
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim() || !repo.trim()) return;
    setBusy("repo"); setErr("");
    const r = await act(() => api.starter(p.id, token.trim(), repo.trim(), priv), { onError: (m) => setErr(m) });
    setBusy("");
    if (r && asState(r)) { close(); onDone(); }
  };
  return (
    <Sheet open={open} onClose={close} title="Create a starter">
      {notReady.has("/api/v2/projects/starter") ? <ComingOnline what="Project starters" /> : (
        <div className="stack">
          <ul className="pj-tree" aria-label="The starter: a plan and empty files. You write the code.">
            {TREE.map((f) => <li key={f}><Icon name={f.endsWith("/") ? "archive" : "file"} size={14} /><code>{f}</code></li>)}
          </ul>
          <Button variant="primary" onClick={zip} disabled={!!busy}>
            {busy === "zip" ? <Working label="Packing your starter…" /> : <><Icon name="download" />Download .zip</>}
          </Button>
          <p className="pj-or"><span>or on GitHub</span></p>
          <form className="stack" onSubmit={submit}>
            <div className="field">
              <label htmlFor="tok">GitHub token</label>
              <input id="tok" className="input" type="password" autoComplete="off" spellCheck={false} placeholder="github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} required aria-describedby="tok-note" />
              <span id="tok-note" className="hint" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Icon name="lock" size={12} />Used once, never stored.</span>
            </div>
            <div className="field"><label htmlFor="repo">Repo name</label><input id="repo" className="input" value={repo} onChange={(e) => setRepo(slug(e.target.value))} required /></div>
            <Switch checked={priv} onChange={setPriv} label="Private" hint="JIA can only check public repos" />
            {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
            <div className="row">{busy === "repo" ? <Working label={label} /> : <><Button type="submit" disabled={!token || !!busy}><Icon name="github" />{err ? "Try again" : "Create repo"}</Button><Button variant="ghost" onClick={close}>Cancel</Button></>}</div>
          </form>
        </div>
      )}
    </Sheet>
  );
}

function DoneSheet({ p, open, onClose }: { p: Project; open: boolean; onClose: () => void }) {
  const { act, notReady } = useJia();
  const [url, setUrl] = useState(p.repo_url);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open) setUrl((u) => u || p.repo_url); }, [open, p.repo_url]);
  const label = useCycle(["Opening your repo…", `Looking for ${p.skills.slice(0, 2).join(" and ")}…`, "Reading the README, code and commits…", "Grading it…", "Rescoring your jobs…"], busy, 2400);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await act(() => api.projectDone(p.id, url.trim()), { onError: (m) => setErr(m) });
    setBusy(false);
    if (r) onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Check my repo">
      {notReady.has("/api/v2/projects/done") ? <ComingOnline what="Repo review" /> : (
        <form className="stack" onSubmit={submit}>
          <p className="small">JIA grades your public repo and rescores your jobs.</p>
          <div className="field"><label htmlFor="rurl">Repository URL</label><input id="rurl" className="input" type="url" placeholder="https://github.com/you/project" value={url} onChange={(e) => setUrl(e.target.value)} required /></div>
          {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
          <div className="row">{busy ? <Working label={label} /> : <><Button type="submit" variant="primary" disabled={!/^https?:\/\/github\.com\//.test(url.trim())}>{err ? "Try again" : "Review it"}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></>}</div>
        </form>
      )}
    </Sheet>
  );
}

const CRIT_ICON: Record<string, IconName> = { readme: "book", checklist: "check", skills: "target", code: "code", tests: "shield", history: "clock", ci: "bolt", license: "file" };
const tone = (s: number) => (s >= 70 ? "good" : s >= 40 ? "mid" : "low");

/** The repo report: every number graded in code from what GitHub shows (prep.grade_repo). */
function RepoReport({ r, onAgain }: { r: RepoReportT; onAgain: () => void }) {
  const reduce = useReducedMotion();
  return (
    <section className="rr" aria-label={`Repo report: grade ${r.grade}, ${r.score} out of 100`}>
      <div className="rr-hero">
        <FitRing value={r.score / 100} size={104} label={`${r.score} out of 100`} />
        <div className="rr-grade"><b className={`rr-letter ${tone(r.score)}`}>{r.grade}</b><span className="tiny">Repo grade</span></div>
        <Button size="sm" variant="ghost" className="rr-again" onClick={onAgain}><Icon name="reset" size={14} />Check again</Button>
      </div>
      <ul className="rr-rows">
        {r.criteria.map((c, i) => (
          <li key={c.key} className={tone(c.score)}>
            <Icon name={CRIT_ICON[c.key] ?? "check"} size={14} />
            <b>{c.label}</b>
            <span className="rr-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={c.score} aria-label={c.label}>
              <motion.i initial={reduce ? false : { width: 0 }} animate={{ width: `${Math.max(c.score, 3)}%` }} transition={{ duration: 0.6, delay: reduce ? 0 : i * 0.06 }} />
            </span>
            <span className="tiny rr-note">{c.note}</span>
          </li>
        ))}
      </ul>
      {r.next.length > 0 && (
        <div className="rr-next">
          <h4 className="pj-label"><Icon name="up" size={14} />Improve next</h4>
          <ol>{r.next.map((t) => <li key={t}>{t}</li>)}</ol>
        </div>
      )}
    </section>
  );
}

const PHASES = ["Plan", "Starter", "Built"] as const;

/** Plan → Starter → Built: where this project is. */
function Progress({ status }: { status: Project["status"] }) {
  const at = status === "todo" ? 0 : status === "building" ? 1 : 2;
  return (
    <ol className="pj-progress" aria-label={`Progress: ${PHASES[at]}`}>
      {PHASES.map((ph, i) => <li key={ph} className={i < at ? "past" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>{i < at && <Icon name="check" size={12} />}{ph}</li>)}
    </ol>
  );
}

/* ---------------------------------------------------------------- the visual mock: layout from code, labels from the handbook */
const FALLBACK: Record<VisualKind, string[]> = {
  dashboard: ["Total", "Change", "Top region", "Trend over time", "By category"],
  flow: ["Data source", "Ingest", "Process", "API", "Client"],
  chat: ["Ask a question", "Here is what I found", "source.pdf"],
  app: ["Your app", "Home", "Search", "Details", "Profile"],
  mobile: ["Your app", "Home", "Search", "Saved", "Profile"],
  report: ["Summary", "Method", "Findings", "Recommendations"],
  camera: ["person", "bottle"],
};
const BARS = [30, 45, 22, 52, 38, 48];
const CHARTS = [
  <svg key="bar" viewBox="0 0 120 60" preserveAspectRatio="none">{BARS.map((h, i) => <rect key={i} className="vb" x={6 + i * 19} y={60 - h} width="12" height={h} rx="2" />)}</svg>,
  <svg key="line" viewBox="0 0 120 60" preserveAspectRatio="none"><polyline className="vl2" points="0,52 20,46 40,50 60,40 80,42 100,34 120,36" /><polyline className="vl" points="0,46 20,38 40,42 60,24 80,28 100,12 120,16" /></svg>,
  <svg key="donut" viewBox="0 0 60 60"><circle className="vd0" cx="30" cy="30" r="20" /><circle className="vd1" cx="30" cy="30" r="20" pathLength="100" strokeDasharray="62 38" transform="rotate(-90 30 30)" /><circle className="vd2" cx="30" cy="30" r="20" pathLength="100" strokeDasharray="22 78" strokeDashoffset="-62" transform="rotate(-90 30 30)" /></svg>,
];
const BOXES: React.CSSProperties[] = [{ left: "8%", top: "22%", width: "30%", height: "62%" }, { left: "56%", top: "40%", width: "18%", height: "34%" },
  { left: "78%", top: "16%", width: "16%", height: "26%" }, { left: "42%", top: "10%", width: "12%", height: "22%" }];

function Art({ kind, title, parts }: { kind: VisualKind; title: string; parts: string[] }) {
  switch (kind) {
    case "dashboard": {
      const charts = parts.slice(3).length ? parts.slice(3, 6) : ["Trend"];
      return (
        <div className="vd">
          <div className="vd-kpis">{parts.slice(0, 3).map((t, i) => <div key={t + i} className="vd-kpi"><span>{t}</span><i style={{ width: `${48 + i * 14}%` }} /></div>)}</div>
          <div className="vd-charts">{charts.map((t, i) => <div key={t + i} className="vd-chart"><span>{t}</span>{CHARTS[i % 3]}</div>)}</div>
        </div>
      );
    }
    case "chat":
      return (
        <div className="vc">
          <div className="vc-top"><i /><span>{title}</span></div>
          <p className="vc-me">{parts[0]}</p>
          <p className="vc-bot">{parts[1]}…{parts[2] && <span className="vc-src"><Icon name="file" size={11} />{parts[2]}</span>}</p>
          <div className="vc-input"><span>Ask anything…</span><Icon name="send" size={14} /></div>
        </div>
      );
    case "app":
      return (
        <div className="va">
          <div className="va-bar"><i /><i /><i /><span>{parts[0]}</span></div>
          <div className="va-body">
            <nav>{parts.slice(1).map((t, i) => <span key={t + i} className={i ? "" : "on"}>{t}</span>)}</nav>
            <div className="va-main"><i className="w70" /><i className="w40" /><div className="va-cards"><b /><b /><b /></div><i className="w55" /></div>
          </div>
        </div>
      );
    case "mobile":
      return (
        <div className="vm"><div className="vm-phone">
          <span className="vm-notch" /><b className="vm-title">{parts[0]}</b>
          {parts.slice(1, 5).map((t, i) => <div key={t + i} className="vm-row"><i /><span>{t}</span></div>)}
          <div className="vm-tabs"><i className="on" /><i /><i /><i /></div>
        </div></div>
      );
    case "report":
      return (
        <div className="vr"><div className="vr-page">
          <b className="vr-title">{title}</b>
          {parts.map((t, i) => <div key={t + i} className="vr-sec"><span>{i + 1}. {t}</span><i /><i className="short" /></div>)}
        </div></div>
      );
    case "camera":
      return (
        <div className="vcam"><span className="vcam-live">LIVE</span>
          {parts.slice(0, 4).map((t, i) => <span key={t + i} className="vcam-box" style={BOXES[i]}><em>{t}</em></span>)}
        </div>
      );
    default:
      return (
        <ol className="vf">{parts.map((t, i) => (
          <li key={t + i}>{i > 0 && <svg className="vf-arrow" viewBox="0 0 24 12" aria-hidden><path d="M1 6h20m-5-5 5 5-5 5" /></svg>}
            <span className="vf-box"><b>{i + 1}</b>{t}</span></li>
        ))}</ol>
      );
  }
}

function Visual({ v }: { v: HandbookT["visual"] }) {
  const kind: VisualKind = v.kind in FALLBACK ? v.kind : "flow";
  const parts = v.parts.length >= 2 ? v.parts : FALLBACK[kind];
  return (
    <figure className="hb-vis" role="img" aria-label={`Wireframe of ${v.title}: ${parts.join(", ")}`}>
      <div className="hb-vis-art" aria-hidden><Art kind={kind} title={v.title} parts={parts} /></div>
      <figcaption className="tiny">A sketch of the finished <b>{v.title}</b> (placeholder shapes, no real data)</figcaption>
    </figure>
  );
}

/* ---------------------------------------------------------------- the handbook: a table of contents and one section at a time */
const SECTIONS = [
  ["build", "What you'll build", "target"], ["stack", "Stack and data", "database"], ["steps", "Milestones", "flag"],
  ["repo", "Repo structure", "code"], ["stretch", "Stretch ideas", "rocket"], ["present", "Present it", "chat"], ["yours", "Make it yours", "bulb"],
] as const;
type Sec = (typeof SECTIONS)[number][0];
/** Written in part 2 of the handbook: shown as skeletons while the server writes them (the page polls). */
const LATER = new Set<Sec>(["steps", "stretch", "present", "yours"]);


function Pending() {
  return (
    <div className="hb-pending" role="status">
      <span className="skel" /><span className="skel" /><span className="skel short" />
      <p className="small">JIA is still writing this section. It will appear here in a moment.</p>
    </div>
  );
}

function Section({ k, p, h }: { k: Sec; p: UnlockProject; h: HandbookT }) {
  const skills = new Set(p.skills.map((s) => s.toLowerCase()));
  switch (k) {
    case "build":
      return (<>
        <div className="hb-brief">
          <span className="hb-brief-ico"><Icon name="bulb" size={20} /></span>
          <div><p className="hb-brief-what">You&apos;ll build <b>{h.visual.title || p.title}</b>.</p>
            <p className="small">{[h.sources[0] && `It starts from ${h.sources[0].name} data`, h.stack.length > 0 && `uses ${h.stack.slice(0, 3).map((x) => x.name).join(", ")}`,
              `and ends as the ${({ dashboard: "dashboard", app: "app", mobile: "app", report: "report", chat: "chatbot" } as Record<string, string>)[h.visual.kind] ?? "finished project"} sketched below`].filter(Boolean).join(", ")}.</p></div>
        </div>
        <Visual v={h.visual} />
        {h.build.length > 0 && <>
          <h4 className="hb-h">When it&apos;s done, you&apos;ll have</h4>
          <ul className="hb-feats" aria-label="When it's done, you'll have">{h.build.map((b) => <li key={b}><span className="hb-feat-ico"><Icon name="check" size={16} /></span>{b}</li>)}</ul>
        </>}
      </>);
    case "stack": {
      const chain = [h.sources[0]?.name, ...h.stack.slice(0, 3).map((s) => s.name), h.visual.title].filter(Boolean) as string[];
      return (<>
        {chain.length >= 3 && (
          <figure className="hb-flow" role="img" aria-label={`How it fits together: ${chain.join(" to ")}`}>
            <ol className="vf" aria-hidden>{chain.map((t, i) => (
              <li key={t + i}>{i > 0 && <svg className="vf-arrow" viewBox="0 0 24 12"><path d="M1 6h20m-5-5 5 5-5 5" /></svg>}
                <span className="vf-box"><Icon name={i === 0 ? "database" : i === chain.length - 1 ? "eye" : "layers"} size={14} />{t}</span></li>
            ))}</ol>
          </figure>
        )}
        <ul className="hb-stack">{h.stack.map((s) => (
          <li key={s.name} className={skills.has(s.name.toLowerCase()) ? "core" : ""}><b>{s.name}</b>{s.why && <span className="small">{s.why}</span>}</li>
        ))}</ul>
        {h.sources.length > 0 && <>
          <h4 className="hb-h">Data to start from</h4>
          <ul className="hb-sources">{h.sources.map((s) => (
            <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer"><Icon name="globe" size={16} /><span><b>{s.name}</b><span className="tiny">{s.what}</span></span><Icon name="ext" size={12} /></a></li>
          ))}</ul>
          {h.data_tip && <p className="hb-tip"><Icon name="info" size={14} />{h.data_tip}</p>}
        </>}
      </>);
    }
    case "steps": {
      const last = p.steps[p.steps.length - 1];
      return (<>
        <div className="hb-time" role="img" aria-label={`About ${h.hours} hours in total across ${h.milestones.length} milestones (JIA's estimate)`}>
          {h.milestones.map((m, i) => <i key={i} style={{ flexGrow: m.hours }}><span>{i + 1}</span></i>)}
        </div>
        <p className="tiny">About {h.hours} hours in total, JIA&apos;s estimate. Go at your own pace.</p>
        <ol className="hb-ms">
          {h.milestones.map((m, i) => (
            <li key={m.title + i}>
              <div className="hb-ms-head"><span className="pj-n" aria-hidden>{i + 1}</span><b>{m.title}</b><span className="pill neutral"><Icon name="clock" size={12} />{m.hours} h</span></div>
              {m.tasks.length > 0 && <ul className="hb-tasks">{m.tasks.map((t) => <li key={t}>{t}</li>)}</ul>}
              {m.done_when && <p className="hb-done"><Icon name="check" size={14} /><span>{m.done_when}</span></p>}
            </li>
          ))}
          {last && <li className="final"><div className="hb-ms-head"><span className="pj-n" aria-hidden><Icon name="github" size={14} /></span><b>{last.title}</b></div></li>}
        </ol>
      </>);
    }
    case "repo":
      return (<>
        <ul className="hb-repo" aria-label="Suggested repository structure">
          <li className="root"><Icon name="file" size={14} /><code>{slug(p.title)}/</code></li>
          {[...h.repo].sort((a, b) => a.path.localeCompare(b.path)).map((r) => {
            const cut = r.path.lastIndexOf("/") + 1;
            return <li key={r.path}><code><span className="dim">{r.path.slice(0, cut)}</span>{r.path.slice(cut)}</code><span>{r.what}</span></li>;
          })}
        </ul>
      </>);
    case "stretch":
      return (
        <ol className="hb-levels">{h.stretch.map((s, i) => (
          <li key={s}><span className="hb-lvl" aria-label={`Level ${i + 1}`}>{[0, 1, 2].map((b) => <i key={b} className={b <= i ? "on" : ""} />)}</span>{s}</li>
        ))}</ol>
      );
    case "present":
      return (<>
        {h.cv_tips.length > 0 && <><h4 className="hb-h"><Icon name="file" size={14} />On your CV</h4><ul className="hb-feats">{h.cv_tips.map((t, i) => <li key={t}><span className="hb-feat-ico">{i + 1}</span>{t}</li>)}</ul></>}
        {h.interview.length > 0 && <><h4 className="hb-h"><Icon name="chat" size={14} />In the interview</h4>
          <ul className="hb-qa">{h.interview.map((x) => (
            <li key={x.q}><p className="hb-q"><Icon name="user" size={14} />{x.q}</p>{x.hint && <p className="hb-a"><Icon name="bulb" size={14} />{x.hint}</p>}</li>
          ))}</ul></>}
      </>);
    default:
      return (<>
        <ul className="hb-yours">
          {h.yours.map((y) => <li key={y.h}><Icon name="sparkle" size={16} /><b>{y.h}</b>{y.d && <span className="small">{y.d}</span>}</li>)}
          <li className="own"><Icon name="plus" size={16} /><b>Your own idea</b><span className="small">Change the data, users or question.</span></li>
        </ul>
      </>);
  }
}

function Handbook({ p, h, drafting }: { p: UnlockProject; h: HandbookT; drafting: boolean }) {
  const [tab, setTab] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();
  const pick = (i: number, focus = false) => { setTab(i); if (focus) tabs.current[i]?.focus(); };
  const keys = (e: React.KeyboardEvent, i: number) => {
    const n = SECTIONS.length;
    const to = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault(); pick((to + n) % n, true);
  };
  const [k, label] = SECTIONS[tab];
  const later = (s: Sec) => drafting && LATER.has(s);
  const { act } = useJia();
  const [saving, setSaving] = useState(false);
  const pdf = async () => {
    setSaving(true);
    const b = await act(() => api.projectPdf(p.id));
    if (b) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = `${slug(p.title)}-handbook.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    setSaving(false);
  };
  return (
    <motion.section className="hb" aria-labelledby={`${p.id}-hb`} initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <div className="hb-toc">
        <h4 id={`${p.id}-hb`} className="pj-label"><Icon name="book" size={14} />Project handbook</h4>
        <div role="tablist" aria-orientation="vertical" aria-labelledby={`${p.id}-hb`} aria-busy={drafting}>
          {SECTIONS.map(([s, l, icon], i) => (
            <button key={s} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab" id={`${p.id}-t-${s}`} aria-controls={`${p.id}-panel`}
              aria-selected={i === tab} tabIndex={i === tab ? 0 : -1} onClick={() => pick(i)} onKeyDown={(e) => keys(e, i)} className={later(s) ? "later" : ""}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={later(s) ? "w" : "r"} className="hb-ico" initial={reduce ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25, delay: reduce ? 0 : LATER.has(s) ? [...LATER].indexOf(s) * 0.12 : 0 }}>
                  {later(s) ? <span className="spin" aria-hidden /> : <Icon name={icon} size={14} />}
                </motion.span>
              </AnimatePresence>
              <span>{l}</span>{later(s) && <span className="sr-only"> (still being written)</span>}
            </button>
          ))}
        </div>
        <Button size="sm" className="hb-pdf" onClick={pdf} disabled={drafting || saving}>
          {saving ? <Working label="Making the PDF…" /> : <><Icon name="download" size={14} />Download PDF</>}
        </Button>
      </div>
      <div className="hb-panel" role="tabpanel" id={`${p.id}-panel`} aria-labelledby={`${p.id}-t-${k}`} tabIndex={0}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={`${k}-${later(k)}`} className="hb-sec" initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, y: -4 }} transition={{ duration: 0.22 }}>
            <h3 className="h4 hb-title"><span className="hb-num">{tab + 1}/{SECTIONS.length}</span>{label}</h3>
            {later(k) ? <Pending /> : <Section k={k} p={p} h={h} />}
          </motion.div>
        </AnimatePresence>
        <div className="hb-nav">
          {tab > 0 ? <Button variant="ghost" size="sm" onClick={() => pick(tab - 1)}><Icon name="back" size={14} />{SECTIONS[tab - 1][1]}</Button> : <span />}
          {tab < SECTIONS.length - 1 && <Button size="sm" onClick={() => pick(tab + 1)}>Next: {SECTIONS[tab + 1][1]}<Icon name="arrow" size={14} /></Button>}
        </div>
      </div>
    </motion.section>
  );
}

function ProjectCard({ p, i }: { p: UnlockProject; i: number }) {
  const { act } = useJia();
  const [sheet, setSheet] = useState<"starter" | "done" | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [err, setErr] = useState("");
  const writing = rewriting || !!p.writing; // only while a request or the server's writer is really running: it always ends
  const h = p.handbook ?? (writing ? p.draft : undefined); // part 1 shows while part 2 is still being written
  const drafting = !p.handbook && !!h;
  const reduce = useReducedMotion();
  const rewrite = async () => {
    setRewriting(true); setErr("");
    await act(() => api.projectBrief(p.id), { onError: (m) => setErr(m) });
    setRewriting(false);
  };
  const problem = err || (!writing ? p.error : "");
  const [cheer, setCheer] = useState(false);
  const built = p.status === "published" || p.status === "done";
  return (
    <motion.article className="card pad-lg pj-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={stagger(i, 0.08)}>
      <header className="pj-head">
        <div className="pj-title">
          <h3 className="h3">{p.title}</h3>
          <div className="chips" style={{ gap: 4 }}>
            {p.kind === "showcase" && <span className="pill brand">Stretch project</span>}
            {p.skills.map((s) => <span key={s} className={`pill ${p.gap_skills?.includes(s) ? "miss" : "neutral"}`}>{s}</span>)}
          </div>
        </div>
        <Progress status={p.status} />
      </header>

      <div className="pj-body">
        <div className="pj-plan">
          {h ? (<motion.div className="pj-plan" initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            <p className="pj-brief">{h.overview}</p>
            {h.goal && <p className="pj-goal"><Icon name="target" size={16} /><span><b>Why it matters:</b> {h.goal}</span></p>}
            <ul className="pj-glance" aria-label="At a glance">
              <li><b className="num">{drafting ? <span className="skel pj-skel-num" aria-label="still being written" /> : h.milestones.length}</b><span>milestones</span></li>
              <li><b className="num">{drafting ? <span className="skel pj-skel-num" aria-label="still being written" /> : `~${h.hours}`}</b><span>hours (estimate)</span></li>
              <li><b className="num">{h.sources.length}</b><span>data source{h.sources.length === 1 ? "" : "s"}</span></li>
            </ul>
            {drafting && <Working label="Writing the milestones and the rest…" />}
          </motion.div>) : writing ? (
            <div className="pj-plan" aria-busy>
              <Working label="JIA is writing your project handbook…" />
              <span className="skel pj-skel" /><span className="skel pj-skel" /><span className="skel pj-skel short" />
            </div>
          ) : (
            <div className="row" role={problem ? "alert" : undefined}>
              {problem && <span className="small" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {problem}</span>}
              <Button size="sm" onClick={rewrite}>{problem ? "Try again" : "Write the handbook"}</Button>
            </div>
          )}
          {p.note && <p className="small" role="note" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} className="inline" /> {p.note}</p>}
        </div>
        {p.unlock && <UnlockMeter u={p.unlock} done={built} />}
      </div>

      {built && p.report && <RepoReport r={p.report} onAgain={() => setSheet("done")} />}

      {h && <Handbook p={p} h={h} drafting={drafting} />}

      <footer className="pj-foot">
        <div className="row">
          {!built && <Button variant={p.status === "todo" ? "primary" : "default"} onClick={() => setSheet("starter")} disabled={!p.steps.length}><Icon name="plus" />Create starter</Button>}
          {p.repo_url && <a className="btn" href={p.repo_url} target="_blank" rel="noreferrer"><Icon name="github" />{built ? "Repo" : "Your starter repo"}</a>}
          {p.pages_url && <a className="btn" href={p.pages_url} target="_blank" rel="noreferrer"><Icon name="ext" />Live demo</a>}
          {!built ? <Button variant={p.status === "building" ? "primary" : "default"} onClick={() => setSheet("done")}><Icon name="check" />I built it — check my repo</Button>
            : !p.report && <Button onClick={() => setSheet("done")}><Icon name="gauge" />Grade my repo</Button>}
        </div>
      </footer>

      <AnimatePresence>
        {cheer && (
          <motion.div className="pj-cheer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onAnimationComplete={() => setTimeout(() => setCheer(false), 1600)}
            role="status" aria-label="Starter ready">
            <div style={{ display: "grid", justifyItems: "center", gap: 8 }}><PublishTick /><b className="h4">Starter ready. Over to you!</b></div>
          </motion.div>
        )}
      </AnimatePresence>
      <StarterSheet p={p} open={sheet === "starter"} onClose={() => setSheet(null)} onDone={() => setCheer(true)} />
      <DoneSheet p={p} open={sheet === "done"} onClose={() => setSheet(null)} />
    </motion.article>
  );
}

export function Projects() {
  const { state, go, act } = useJia();
  // Ask the server to write missing handbooks (in the background; the store polls while busy). Asks again once JIA is
  // free, so a handbook skipped while another job ran never waits forever; a failed one shows its own retry instead.
  const missing = !!state?.projects.some((p) => (!p.handbook || !p.steps.length) && !p.error && !p.writing);
  const busy = !!state?.busy;
  useEffect(() => { if (missing && !busy) void act(() => api.projects(), { quiet: true }); }, [act, missing, busy]);
  if (!state) return null;
  return (
    <div className="stack-lg">
      <StageHead eyebrow="Step 6 · Projects" title="Prove it with a project"
        lead="One small project that covers your biggest gaps."
        art={<div style={{ display: "grid", placeItems: "center", height: "100%" }}><PublishTick size={130} /></div>} />
      {state.projects.length ? (
        <div className="stack-lg">{state.projects.map((p, i) => <ProjectCard key={p.id} p={p} i={i} />)}</div>
      ) : (
        <div className="soon"><p className="h4">No project yet</p><p className="small">Choose your plan on the Apply or prepare step first.</p>
          <Button onClick={() => go("decide")}>Choose your plan</Button></div>
      )}
      <div className="row"><Button variant="primary" size="lg" onClick={() => go("cv")}>Next: your CV<Icon name="arrow" /></Button></div>
    </div>
  );
}
