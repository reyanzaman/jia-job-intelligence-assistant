"use client";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { api, asState } from "@/lib/api";
import { stagger } from "@/lib/motion";
import { usePip } from "@/lib/store";
import type { Project, UnlockProject } from "@/lib/types";
import { PublishTick } from "../graphics/PublishTick";
import { UnlockMeter } from "../graphics/UnlockMeter";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { useCycle, Working } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { Sheet } from "../ui/Sheet";
import { StageHead } from "../ui/StageHead";
import { Switch } from "../ui/Switch";

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "pip-project";

/** What a starter holds: the plan and empty files. Pip never writes the solution. */
const TREE: [string, string][] = [
  ["README.md", "your brief, milestones to tick, “make it yours” ideas"],
  ["data/", "where to get the dataset or API"],
  ["src/ · tests/", "empty files with a TODO per milestone"],
  ["requirements / package", "the libraries to install"],
];

function StarterSheet({ p, open, onClose, onDone }: { p: Project; open: boolean; onClose: () => void; onDone: () => void }) {
  const { act, notReady } = usePip();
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
          <p className="small">A starting point, not the answer. You write the code.</p>
          <ul className="pj-tree" aria-label="What the starter contains">
            {TREE.map(([f, what]) => <li key={f}><Icon name="file" size={14} /><code>{f}</code><span>{what}</span></li>)}
          </ul>
          <Button variant="primary" onClick={zip} disabled={!!busy}>
            {busy === "zip" ? <Working label="Packing your starter…" /> : <><Icon name="download" />Download starter (.zip)</>}
          </Button>
          <p className="pj-or"><span>or put it on your GitHub</span></p>
          <form className="stack" onSubmit={submit}>
            <div className="field">
              <label htmlFor="tok">GitHub token <span className="opt">fine-grained, “Contents” write</span></label>
              <input id="tok" className="input" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} required aria-describedby="tok-note" />
              <span id="tok-note" className="hint"><Icon name="lock" size={12} /> Used once for this request. Never stored.</span>
            </div>
            <div className="field"><label htmlFor="repo">Repository name</label><input id="repo" className="input" value={repo} onChange={(e) => setRepo(slug(e.target.value))} required /></div>
            <Switch checked={priv} onChange={setPriv} label="Private repository" hint="Make it public when you want Pip to check it" />
            {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
            <div className="row">{busy === "repo" ? <Working label={label} /> : <><Button type="submit" disabled={!token || !!busy}><Icon name="github" />{err ? "Try again" : "Create starter repo"}</Button><Button variant="ghost" onClick={close}>Cancel</Button></>}</div>
          </form>
        </div>
      )}
    </Sheet>
  );
}

function DoneSheet({ p, open, onClose }: { p: Project; open: boolean; onClose: () => void }) {
  const { act, notReady } = usePip();
  const [url, setUrl] = useState(p.repo_url);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open) setUrl((u) => u || p.repo_url); }, [open, p.repo_url]);
  const label = useCycle(["Opening your repo…", `Looking for ${p.skills.slice(0, 2).join(" and ")}…`, "Reading the README and code…", "Rescoring your jobs…"], busy, 2400);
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
          <p className="small">Pip reads your public repo, looks for {p.skills.join(", ")}, and rescores your jobs.</p>
          <div className="field"><label htmlFor="rurl">Repository URL</label><input id="rurl" className="input" type="url" placeholder="https://github.com/you/project" value={url} onChange={(e) => setUrl(e.target.value)} required /></div>
          {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {err}</p>}
          <div className="row">{busy ? <Working label={label} /> : <><Button type="submit" variant="primary" disabled={!/^https?:\/\/github\.com\//.test(url.trim())}>{err ? "Try again" : "Review it"}</Button><Button variant="ghost" onClick={onClose}>Cancel</Button></>}</div>
        </form>
      )}
    </Sheet>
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

function ProjectCard({ p, i }: { p: UnlockProject; i: number }) {
  const { state, act } = usePip();
  const [sheet, setSheet] = useState<"starter" | "done" | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [err, setErr] = useState("");
  const writing = !p.brief && !p.steps.length && (rewriting || !!state?.busy) && !err;
  const label = useCycle(["Picking a public dataset or API…", "Planning evening-sized steps…", "Checking it proves the right skills…", "Writing your CV line…"], writing, 2600);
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
          {p.brief && <p className="pj-brief">{p.brief}</p>}
          {p.data?.url && (
            <a className="pj-data" href={p.data.url} target="_blank" rel="noreferrer"><Icon name="globe" size={14} />Start from: <b>{p.data.name || p.data.url.replace(/^https?:\/\//, "").split("/")[0]}</b><Icon name="ext" size={12} /></a>
          )}
          {p.steps.length > 0 && (
            <section aria-labelledby={`${p.id}-steps`}>
              <h4 id={`${p.id}-steps`} className="pj-label">How to finish it</h4>
              <ol className="pj-steps">
                {p.steps.map((s, k) => <li key={s.title + k}><span className="pj-n" aria-hidden>{k + 1}</span><span><b>{s.title}</b>{s.detail && <span className="small">{s.detail}</span>}</span></li>)}
              </ol>
            </section>
          )}
          {(p.ideas?.length ?? 0) > 0 && (
            <section className="pj-yours" aria-labelledby={`${p.id}-yours`}>
              <h4 id={`${p.id}-yours`} className="pj-label"><Icon name="sparkle" size={14} />Make it your own</h4>
              <ul>{p.ideas!.map((x) => <li key={x}>{x}</li>)}</ul>
            </section>
          )}
          {writing && <Working label={label} />}
          {!p.brief && !p.steps.length && !writing && (
            <div className="row" role={problem ? "alert" : undefined}>
              {problem && <span className="small" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} /> {problem}</span>}
              <Button size="sm" onClick={rewrite}>{problem ? "Try again" : "Write the plan"}</Button>
            </div>
          )}
          {p.note && <p className="small" role="note" style={{ color: "var(--amber-ink)" }}><Icon name="alert" size={14} className="inline" /> {p.note}</p>}
        </div>
        {p.unlock && <UnlockMeter u={p.unlock} done={built} />}
      </div>

      <footer className="pj-foot">
        {p.cv_line && <p className="small pj-cv"><b>{built ? "On your CV:" : "When it's done, your CV gets:"}</b> {p.cv_line}</p>}
        <div className="row">
          {!built && <Button variant={p.status === "todo" ? "primary" : "default"} onClick={() => setSheet("starter")} disabled={!p.steps.length}><Icon name="plus" />Create starter</Button>}
          {p.repo_url && <a className="btn" href={p.repo_url} target="_blank" rel="noreferrer"><Icon name="github" />{built ? "Repo" : "Your starter repo"}</a>}
          {p.pages_url && <a className="btn" href={p.pages_url} target="_blank" rel="noreferrer"><Icon name="ext" />Live demo</a>}
          {!built && <Button variant={p.status === "building" ? "primary" : "default"} onClick={() => setSheet("done")}><Icon name="check" />I built it — check my repo</Button>}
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
  const { state, go, act } = usePip();
  // Entering the stage asks the server to fill in empty project briefs (in the background; the store polls while busy).
  useEffect(() => { void act(() => api.projects(), { quiet: true }); }, [act]);
  if (!state) return null;
  return (
    <div className="stack-lg">
      <StageHead eyebrow="Step 5 · Projects" title="Prove it with a project"
        lead="One small project you build yourself covers your biggest gaps. Pip counts, in code, how many listings it opens up."
        art={<div style={{ display: "grid", placeItems: "center", height: "100%" }}><PublishTick size={130} /></div>} />
      {state.projects.length ? (
        <div className="stack-lg">{state.projects.map((p, i) => <ProjectCard key={p.id} p={p} i={i} />)}</div>
      ) : (
        <div className="soon"><p className="h4">No project yet</p><p className="small">Choose your jobs and plan on the Analysis step, and Pip will suggest a portfolio project for them.</p>
          <Button onClick={() => go("analysis")}>Go to Analysis</Button></div>
      )}
      <div className="row"><Button variant="primary" size="lg" onClick={() => go("cv")}>Next: your CV<Icon name="arrow" /></Button></div>
    </div>
  );
}
