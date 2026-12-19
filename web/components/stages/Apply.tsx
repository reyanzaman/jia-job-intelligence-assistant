"use client";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, fileUrl } from "@/lib/api";
import { spring } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Application, AppStatus, JiaState } from "@/lib/types";
import { useCycle, Working } from "../ui/Controls";
import { LanesArt } from "../graphics/StageArt";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { Icon, type IconName } from "../ui/Icon";
import { StageHead } from "../ui/StageHead";
import { firstName, Logo } from "./Jobs";
import s from "./Apply.module.css";

const SENT: AppStatus[] = ["submitted", "interview", "offer", "rejected"];
/** The three steps every application moves through, shown as a tracker on the list and the detail. */
const TRACK: { label: string; icon: IconName }[] = [
  { label: "Pack ready", icon: "briefcase" }, { label: "You apply", icon: "copy" }, { label: "Sent", icon: "send" },
];

/** What each status means to the student, and its pill colour. */
const STATUS: Record<AppStatus, [string, string]> = {
  draft: ["Draft", "neutral"], filling: ["Auto-filling", "info"], awaiting_approval: ["Approve to send", "brand"],
  manual: ["Your turn", "brand"], failed: ["Needs a retry", "warn"], submitted: ["Submitted", "have"],
  interview: ["Interview", "have"], offer: ["Offer", "have"], rejected: ["Not this time", "neutral"],
};
/** The student applies themself with the pack (the owner removed auto-fill): any unsent application with a pack. */
const selfServe = (a: Application) => !!a.cover_letter && !SENT.includes(a.status);

/** How far along the tracker an application is: 0 = still drafting, 3 = sent. */
function progress(a: Application): number {
  if (SENT.includes(a.status)) return 3;
  return a.cover_letter ? (a.status === "manual" ? 2 : 1) : 0;
}

const host = (u?: string) => { try { return new URL(u ?? "").hostname.replace(/^www\./, ""); } catch { return "the site"; } };

/** A distinct icon per answer, so the copy buttons are told apart at a glance. */
function fieldIcon(f: string): IconName {
  const t = f.toLowerCase();
  if (t.includes("cover")) return "quote";
  if (t.includes("why")) return "question";
  if (t.includes("start") || t.includes("date") || t.includes("available")) return "calendar";
  if (t.includes("legal") || t.includes("work in") || t.includes("visa") || t.includes("permit")) return "shield";
  if (t.includes("salary") || t.includes("allowance") || t.includes("pay")) return "wallet";
  if (t.includes("github")) return "github";
  if (t.includes("linkedin") || t.includes("portfolio") || t.includes("website")) return "link";
  if (t.includes("phone")) return "chat";
  if (t.includes("email")) return "mail";
  return "clipboard";
}

/** Copy text, and say "Copied" on the button for a moment. */
function useCopy() {
  const [done, setDone] = useState("");
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(""), 1600); return () => clearTimeout(t); }, [done]);
  return { done, copy: async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setDone(key); } catch { setDone(""); } } };
}

/** Pack ready, you apply, sent: a small animated tracker. `at` runs 0..3; 3 means every step is done (sent). */
function Tracker({ at, compact = false }: { at: number; compact?: boolean }) {
  return (
    <ol className={`${s.tracker} ${compact ? s.compact : ""}`} aria-label={at >= TRACK.length ? "All steps done: sent" : `Step ${at + 1} of ${TRACK.length}: ${TRACK[at].label}`}>
      {TRACK.map((t, i) => {
        const st = i < at ? "done" : i === at ? "now" : "todo";
        return (
          <li key={t.label} className={s[st]}>
            <span className={s.node}>{st === "done" ? <Icon name="check" size={compact ? 11 : 14} /> : <Icon name={t.icon} size={compact ? 11 : 14} />}</span>
            {!compact && <span className={s.tlabel}>{t.label}</span>}
            {i < TRACK.length - 1 && <span className={s.bar}><motion.i initial={false} animate={{ scaleX: i < at ? 1 : 0 }} transition={spring} /></span>}
          </li>
        );
      })}
    </ol>
  );
}

/** Jobs that take applications by email: a draft only when asked, copy buttons, and a mailto link. Never sends. */
function EmailDraft({ id, app }: { id: string; app: Application }) {
  const { act } = useJia();
  const e = app.email;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [subject, setSubject] = useState(e.subject);
  const [body, setBody] = useState(e.body);
  useEffect(() => { setSubject(e.subject); setBody(e.body); }, [e.subject, e.body]);
  const { done, copy } = useCopy();
  const label = useCycle(["Reading your pack and CV…", "Writing the subject line…", "Keeping it short and professional…"], busy, 2200);
  const draft = async () => { setBusy(true); setErr(""); await act(() => api.applyEmail(id), { onError: setErr }); setBusy(false); };
  // The address was checked on the server (a plain address, no "?" or "&"), so only the subject and body need encoding.
  const mailto = `mailto:${e.to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const copyBtn = (k: string, text: string, what: string) => (
    <Button size="sm" variant="ghost" onClick={() => copy(k, text)} aria-label={`Copy ${what}`}><Icon name={done === k ? "check" : "copy"} size={16} />{done === k ? "Copied" : "Copy"}</Button>
  );
  return (
    <section className={s.panel} aria-labelledby={`mail-${id}`}>
      <div className={s.turnHead}>
        <span className={`${s.badge} ${s.sky}`}><Icon name="mail" size={22} /></span>
        <div>
          <h3 id={`mail-${id}`}>This job takes applications by email</h3>
          <p>Send it to <b>{e.to}</b> from your own email. JIA drafts it; you attach your CV and press send.</p>
        </div>
      </div>
      {!e.drafted ? (
        busy ? <Working label={label} /> : (
          <div className={s.actions}>
            <Button variant="primary" onClick={draft}><Icon name="pen" />Draft the email for me</Button>
            {copyBtn("to", e.to, "the email address")}
          </div>
        )
      ) : (
        <>
          <div className={s.qa}>
            <div className={s.row}><span className={s.lbl}>To</span>{copyBtn("to", e.to, "the email address")}</div>
            <span className={s.mono}>{e.to}</span>
          </div>
          <div className={s.qa}>
            <div className={s.row}><label htmlFor={`sub-${id}`}>Subject</label>{copyBtn("sub", subject, "the subject")}</div>
            <input id={`sub-${id}`} className="input" value={subject} onChange={(x) => setSubject(x.target.value)} />
          </div>
          <div className={s.qa}>
            <div className={s.row}><label htmlFor={`body-${id}`}>Email</label>{copyBtn("body", body, "the email")}</div>
            <textarea id={`body-${id}`} className="textarea" style={{ minHeight: 180 }} value={body} onChange={(x) => setBody(x.target.value)} />
          </div>
          {(e.attachments?.length ?? 0) > 0 && (
            <div className={s.qa}>
              <span className={s.lbl}>Attach</span>
              <ul className={s.attach}>
                {e.attachments!.map((a) => <li key={a.file}><Icon name="file" size={16} />{a.label}<a href={fileUrl(a.file)} download>Download</a></li>)}
              </ul>
            </div>
          )}
          <div className={s.actions}>
            <a className="btn primary" href={mailto}><Icon name="mail" />Open in my email app</a>
            <Button variant="ghost" onClick={draft} disabled={busy}>{busy ? <Working label={label} /> : <><Icon name="reset" />Draft again</>}</Button>
          </div>
          <p className="small" style={{ margin: 0 }}>Your email app opens with this filled in. Attach your CV there yourself, then press send.</p>
          <span className="sr-only" aria-live="polite">{done ? "Copied to clipboard" : ""}</span>
        </>
      )}
      {err && <p className="small" role="alert" style={{ color: "var(--amber-ink)", margin: 0 }}><Icon name="alert" size={14} /> {err}</p>}
    </section>
  );
}

/** Re-posting sites are the only place some jobs are listed (unlockd/jobs.py listing); their copies can outlive the job. */
function ListingNote({ app }: { app: Application }) {
  if (!app.job.reposted) return null;
  return <p className={s.note}><Icon name="info" size={14} />{app.job.listed_on} copies listings. If it shows other jobs, this one has closed.</p>;
}

function Detail({ id, app }: { id: string; app: Application }) {
  const { act, state } = useJia();
  const [err, setErr] = useState("");
  const drafting = (app.status === "draft" && !app.cover_letter && !!state?.busy);
  const draftLabel = useCycle([`Tailoring your CV to ${app.job.company}…`, "Writing the cover letter…", "Checking every claim against your CV…",
    "Answering the usual application questions…", "Rendering the PDF and DOCX…"], drafting, 3000);
  const [letter, setLetter] = useState(app.cover_letter);
  const [answers, setAnswers] = useState(app.answers);
  const { done, copy } = useCopy();
  useEffect(() => { setLetter(app.cover_letter); setAnswers(app.answers); }, [app.cover_letter, app.answers]);
  const job = app.job;
  const link = app.apply_url || job.url;
  const hasPack = !!app.cover_letter;
  const isEmail = !!app.email?.to;
  const calm = selfServe(app);
  const everything = [letter && `Cover letter\n\n${letter}`, ...answers.map((a) => `${a.field}\n${a.value}`)].filter(Boolean).join("\n\n");
  const [label, tone] = calm ? STATUS.manual : STATUS[app.status] ?? [app.status, "neutral"];
  const sent = SENT.includes(app.status);
  const cvErrors = cvErrorCount(state);

  const setStatus = (st: AppStatus) => act(() => api.applyStatus(id, st), { onError: setErr });
  // Opening the listing moves the tracker to "You apply"
  const openBtn = link && (
    <a className="btn primary lg" href={link} target="_blank" rel="noopener noreferrer" onClick={() => { if (app.status !== "manual") void setStatus("manual"); }}>
      <Icon name="ext" />Apply on {host(link)}</a>
  );
  const copyAll = everything && (
    <Button size="lg" onClick={() => copy("all", everything)}><Icon name={done === "all" ? "check" : "copy"} />{done === "all" ? "Copied" : "Copy all my answers"}</Button>
  );
  const fields = [...(letter ? [{ field: "Cover letter", value: letter }] : []), ...answers];

  return (
    <motion.section key={id} className={`card pad-lg stack ${s.detail}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={spring} aria-labelledby="ad-h">
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <Logo job={job} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="ad-h" className="h4">{job.title}</h2>
          <div className="small">{job.company} · {job.location}</div>
        </div>
        <span className={`pill ${tone}`}>{label}</span>
      </div>
      <Tracker at={progress(app)} />
      {(err || (app.status === "failed" && app.error && !calm)) && (
        <p className="small" role="alert" style={{ color: "var(--amber-ink)", margin: 0 }}><Icon name="alert" size={14} /> {err || app.error}</p>
      )}
      {cvErrors > 0 && !sent && (
        <p className={s.warn} role="status"><Icon name="alert" size={16} />
          Your CV still has {cvErrors} error{cvErrors === 1 ? "" : "s"} to fix. You can still apply, but recruiters see them too. Fix them on the CV step first if you can.</p>
      )}
      {drafting && <Working label={draftLabel} />}

      {isEmail && hasPack && !sent && <EmailDraft id={id} app={app} />}

      {calm && !isEmail && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className={s.panel} role="status">
          <div className={s.turnHead}>
            <span className={`${s.badge} ${s.brand}`}><Icon name="user" size={22} /></span>
            <div><h3>Your turn to apply</h3></div>
          </div>
          <ol className={s.howto} aria-label="How to apply">
            {[["ext", "Open the listing"], ["copy", "Paste your answers"], ["send", "Submit on their site"], ["check", "Tell JIA it's sent"]].map(([ic, t], i) => (
              <motion.li key={t} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.06 * i }}>
                <span className={s.num}>{i + 1}</span><Icon name={ic as IconName} size={16} />{t}
              </motion.li>
            ))}
          </ol>
          <div className={s.actions}>
            {openBtn}
            <Button variant="go" size="lg" onClick={() => setStatus("submitted")}><Icon name="check" />I submitted it</Button>
          </div>
          {fields.length > 0 && (
            <div className={s.copies} role="group" aria-label="Copy one answer">
              {fields.map((f, i) => (
                <button key={f.field} type="button" className="chip" onClick={() => copy(`f${i}`, f.value)} aria-label={`Copy: ${f.field}`}>
                  <Icon name={done === `f${i}` ? "check" : fieldIcon(f.field)} size={14} />{done === `f${i}` ? "Copied" : f.field}
                </button>
              ))}
            </div>
          )}
          <ListingNote app={app} />
        </motion.div>
      )}

      {!hasPack && !drafting && (
        <div className={s.actions}>
          <Button variant="primary" size="lg" onClick={async () => { setErr(""); await act(() => api.applyPrepare([id]), { onError: setErr }); }}><Icon name="reset" />Draft again</Button>
        </div>
      )}
      {isEmail && hasPack && !sent && (
        <div className={s.actions}><Button variant="go" size="lg" onClick={() => setStatus("submitted")}><Icon name="check" />I sent it</Button></div>
      )}

      {sent && (
        <div className={s.panel}>
          <div className={s.turnHead}>
            <span className={`${s.badge} ${s.mint}`}><Icon name="send" size={22} /></span>
            <div><h3>{app.status === "submitted" ? `Sent to ${job.company}` : label}</h3><p>Keep this up to date as you hear back.</p></div>
          </div>
          <div className={s.track} role="group" aria-label="Update status">
            {SENT.map((st) => (
              <button key={st} className="chip" aria-pressed={app.status === st} onClick={() => setStatus(st)}>{STATUS[st][0]}</button>
            ))}
          </div>
        </div>
      )}

      {hasPack && (
        <div className={s.pack}>
          <div className={s.packHead}>
            <h3>Your application pack</h3>
            {copyAll && app.status !== "manual" && <Button size="sm" variant="ghost" onClick={() => copy("all", everything)}><Icon name={done === "all" ? "check" : "copy"} size={16} />{done === "all" ? "Copied" : "Copy everything"}</Button>}
          </div>
          <div className={s.files}>
            {app.files?.pdf && <a className={s.file} href={fileUrl(app.files.pdf)} download><span className={s.red}><Icon name="file" /></span><span>Tailored CV<small>PDF</small></span></a>}
            {app.files?.docx && <a className={s.file} href={fileUrl(app.files.docx)} download><span className={s.skyTile}><Icon name="pen" /></span><span>Tailored CV<small>Word</small></span></a>}
            {letter && <a className={s.file} href={`data:text/plain;charset=utf-8,${encodeURIComponent(letter)}`} download={`Cover letter - ${job.company}.txt`}><span><Icon name="quote" /></span><span>Cover letter<small>Text</small></span></a>}
            {app.status !== "manual" && link && <a className={s.file} href={link} target="_blank" rel="noopener noreferrer"><span className={s.mintTile}><Icon name="link" /></span><span>Listing<small title={host(link)}>{host(link)}</small></span></a>}
          </div>
          <div className={s.qa}>
            <div className={s.row}><label htmlFor="cl"><Icon name="quote" size={14} /> Cover letter</label>
              <Button size="sm" variant="ghost" onClick={() => copy("cl", letter)}><Icon name={done === "cl" ? "check" : "copy"} size={16} />{done === "cl" ? "Copied" : "Copy"}</Button></div>
            <textarea id="cl" className="textarea" style={{ minHeight: 220 }} value={letter} onChange={(e) => setLetter(e.target.value)} />
          </div>
          {answers.map((a, i) => (
            <div key={i} className={s.qa}>
              <div className={s.row}><label htmlFor={`an-${i}`}><Icon name={fieldIcon(a.field)} size={14} /> {a.field}</label>
                <Button size="sm" variant="ghost" onClick={() => copy(`a${i}`, answers[i].value)} aria-label={`Copy answer: ${a.field}`}>
                  <Icon name={done === `a${i}` ? "check" : "copy"} size={16} />{done === `a${i}` ? "Copied" : "Copy"}</Button></div>
              <textarea id={`an-${i}`} className="textarea" style={{ minHeight: 72 }} value={a.value} onChange={(e) => setAnswers((x) => x.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} />
            </div>
          ))}
          <span className="sr-only" aria-live="polite">{done ? "Copied to clipboard" : ""}</span>
        </div>
      )}

    </motion.section>
  );
}

/** Errors the CV step found and the student hasn't fixed (unlockd/v2.py _cv_check). */
const cvErrorCount = (st: JiaState | null) => st?.cv_check?.errors ?? 0;

/** Download a ZIP the server builds: every pack, or everything JIA made this session. */
function useZip() {
  const { act } = useJia();
  const [busy, setBusy] = useState("");
  const get = async (everything: boolean) => {
    setBusy(everything ? "all" : "apps");
    const r = await act(() => api.applyZip(everything), { quiet: true });
    setBusy("");
    if (r?.file) { const a = document.createElement("a"); a.href = fileUrl(r.file); a.download = r.file; document.body.appendChild(a); a.click(); a.remove(); }
  };
  return { busy, get };
}

const CONFETTI = ["var(--brand)", "var(--mint)", "var(--amber)", "var(--sky)", "var(--red)"];
/** Every application is sent: say well done, sum up the round, and offer the next one (or to keep it all). */
function Celebration({ state }: { state: JiaState }) {
  const { go, startOver } = useJia();
  const zip = useZip();
  const apps = Object.values(state.applications);
  const name = firstName(state.profile.name);
  const stats: [string, number, IconName][] = [
    ["Jobs scored for you", state.jobs.length, "target"],
    ["Applications sent", apps.filter((a) => SENT.includes(a.status)).length, "send"],
    ["Interviews practised", Object.values(state.interview ?? {}).filter((i) => i.turns > 0).length, "users"],
    ["Projects planned", state.projects?.length ?? 0, "rocket"],
  ];
  return (
    <motion.section className={`card pad-lg ${s.celebrate}`} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={spring} aria-labelledby="cg-h">
      <div className={s.confetti} aria-hidden>
        {Array.from({ length: 28 }, (_, i) => (
          <motion.i key={i} style={{ left: `${(i * 37) % 100}%`, background: CONFETTI[i % CONFETTI.length] }}
            initial={{ y: -20, opacity: 0, rotate: 0 }} animate={{ y: [-20, 160 + (i % 5) * 30], opacity: [0, 1, 0], rotate: (i % 2 ? 1 : -1) * 220 }}
            transition={{ duration: 2.2 + (i % 4) * 0.3, delay: (i % 7) * 0.12, ease: "easeOut" }} />
        ))}
      </div>
      <motion.span className={s.trophy} initial={{ scale: 0.4, rotate: -12 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...spring, delay: 0.15 }}><Icon name="trophy" size={34} /></motion.span>
      <h2 id="cg-h" className="h3" style={{ margin: 0 }}>Congratulations{name ? `, ${name}` : ""}! Every application is out.</h2>
      <p className="sub" style={{ margin: 0, maxWidth: "60ch" }}>That&apos;s a full round: jobs found and scored, packs tailored, interviews practised and applications sent. Keep their statuses up to date as replies come in.</p>
      <div className={s.stats}>
        {stats.map(([l, n, ic], i) => (
          <motion.div key={l} className={s.stat} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...spring, delay: 0.25 + 0.08 * i }}>
            <Icon name={ic} size={18} /><b>{n}</b><span>{l}</span>
          </motion.div>
        ))}
      </div>
      <div className={s.actions} style={{ justifyContent: "center" }}>
        <Button variant="primary" size="lg" onClick={() => go("jobs")}><Icon name="search" />Start another round</Button>
        <Button size="lg" onClick={() => zip.get(true)} loading={zip.busy === "all"} loadingLabel="Packing everything…"><Icon name="archive" />Save everything (ZIP)</Button>
        <Button size="lg" variant="ghost" onClick={() => { void startOver(); }}><Icon name="reset" />Start fresh</Button>
      </div>
      <p className="tiny" style={{ margin: 0 }}>“Save everything” downloads your CVs, packs, course and interview records and job list. JIA keeps sessions in memory only, so save before you close the tab.</p>
    </motion.section>
  );
}

export function Apply() {
  const { state, act, notReady, pending } = useJia();
  const apps = useMemo(() => state?.applications ?? {}, [state?.applications]);
  const ids = Object.keys(apps);
  const [cur, setCur] = useState(ids[0] ?? "");
  const zip = useZip();
  useEffect(() => { if (!cur && ids[0]) setCur(ids[0]); }, [cur, ids]);
  const targets = state ? state.selected.filter((j) => !apps[j]) : [];
  // Packs start by themselves on arrival: no "Prepare" button to press. Once per set of jobs, so a failed queue isn't retried in a loop.
  const asked = useRef("");
  const key = targets.join(",");
  const off = notReady.has("/api/v2/apply/prepare");
  useEffect(() => {
    if (!key || off || pending || asked.current === key) return;
    asked.current = key;
    void act(() => api.applyPrepare(key.split(",")), { quiet: true });
  }, [key, off, pending, act]);
  if (!state) return null;
  const byId = Object.fromEntries(state.jobs.map((j) => [j.id, j]));
  const allSent = ids.length > 0 && ids.every((i) => SENT.includes(apps[i].status));
  const counts = TRACK.map((_, i) => ids.filter((id) => progress(apps[id]) === i + 1).length);
  return (
    <div className="stack-lg">
      <StageHead eyebrow="Step 9 · Apply" title="Send it, on your terms"
        lead="A tailored pack for each job. You apply; JIA keeps track." art={<LanesArt />} />
      <AnimatePresence>{allSent && <Celebration state={state} />}</AnimatePresence>
      {off ? <ComingOnline what="Applications" /> : (
        <div className={`card ${s.summary}`}>
          <div className={s.pipe} aria-label="Applications by step">
            {TRACK.map((t, i) => (
              <div key={t.label} className={s.pipeStep}>
                <span className={`${s.badge} ${[s.brand, s.amber, s.mint][i]}`}><Icon name={t.icon} size={18} /></span>
                <motion.b key={counts[i]} initial={{ scale: 1.3, opacity: 0.4 }} animate={{ scale: 1, opacity: 1 }} transition={spring}>{counts[i]}</motion.b>
                <span>{t.label}</span>
              </div>
            ))}
          </div>
          <div className={s.summaryAct}>
            {targets.length > 0 && <Working label={`Preparing ${targets.length} pack${targets.length === 1 ? "" : "s"}: ${targets.slice(0, 3).map((t) => byId[t]?.company).filter(Boolean).join(", ")}…`} />}
            <Button onClick={() => zip.get(false)} loading={zip.busy === "apps"} loadingLabel="Zipping…" disabled={!ids.some((i) => apps[i].cover_letter)}>
              <Icon name="archive" />Download all (ZIP)</Button>
            <span className={s.zipNote}>Per job: tailored CV (PDF + Word), cover letter, answers, listing link</span>
          </div>
        </div>
      )}
      {ids.length > 0 ? (
        <div className={s.board}>
          <LayoutGroup>
            <div className={s.list} role="list" aria-label="Your applications">
              {ids.map((id) => {
                const a = apps[id];
                const [lab, tone] = selfServe(a) ? STATUS.manual : STATUS[a.status] ?? [a.status, "neutral"];
                return (
                  <motion.button layout transition={spring} key={id} role="listitem" className={s.item} aria-pressed={cur === id} onClick={() => setCur(id)}>
                    <Logo job={a.job} size={36} />
                    <span className={s.itemText}><b>{a.job.company}</b><span className="tiny">{a.job.title}</span>
                      <span className={s.itemFoot}><span className={`pill ${tone}`}>{a.status === "filling" ? <><span className="spin" aria-hidden />Filling</> : a.status === "draft" && !a.cover_letter ? <><span className="spin" aria-hidden />Drafting</> : lab}</span>
                        <Tracker at={progress(a)} compact /></span></span>
                  </motion.button>
                );
              })}
            </div>
          </LayoutGroup>
          {cur && apps[cur] && <Detail key={cur} id={cur} app={apps[cur]} />}
        </div>
      ) : !targets.length && (
        <div className="soon"><p className="h4">Nothing to apply to yet</p><p className="small">Select jobs on the board, then come back here.</p></div>
      )}
    </div>
  );
}
