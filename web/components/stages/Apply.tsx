"use client";
import { LayoutGroup, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { api, fileUrl } from "@/lib/api";
import { spring } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { Application, AppStatus } from "@/lib/types";
import { StepLoader, useCycle, Working, type LoadStep } from "../ui/Controls";
import { LanesArt } from "../graphics/StageArt";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { Icon } from "../ui/Icon";
import { Sheet } from "../ui/Sheet";
import { StageHead } from "../ui/StageHead";
import { Logo } from "./Jobs";
import s from "./Apply.module.css";

const LANES: { title: string; statuses: AppStatus[] }[] = [
  { title: "Draft", statuses: ["draft", "failed"] },
  { title: "Jia is filling", statuses: ["filling"] },
  { title: "Your turn", statuses: ["awaiting_approval", "manual"] },
  { title: "Sent", statuses: ["submitted", "interview", "offer", "rejected"] },
];

/** What each status means to the student, and its pill colour. */
const STATUS: Record<AppStatus, [string, string]> = {
  draft: ["Draft", "neutral"], filling: ["Auto-filling", "info"], awaiting_approval: ["Approve to send", "brand"],
  manual: ["Apply yourself", "miss"], failed: ["Needs a retry", "warn"], submitted: ["Submitted", "have"],
  interview: ["Interview", "have"], offer: ["Offer", "have"], rejected: ["Not this time", "neutral"],
};
/** Auto-fill stepped aside (login, captcha, no form, slow or expired site): one calm message, not the details.
 *  "setup" (the host has no browser) is the owner's problem, so that one keeps its error text. */
const selfServe = (a: Application) => a.status === "manual" || (a.status === "failed" && !!a.cover_letter && !!a.stop && a.stop !== "setup");

const host = (u?: string) => { try { return new URL(u ?? "").hostname.replace(/^www\./, ""); } catch { return "the site"; } };

const FILL = [["launch", "Starting a private browser"], ["open", "Opening the listing"], ["find", "Finding the application form"],
  ["fill", "Filling in your details and CV"], ["approval", "Waiting for your approval"]] as const;
/** Auto-fill's real phases as a checklist; the last log line says what happened in the current one. */
function fillSteps(app: Application): LoadStep[] {
  const at = app.status === "awaiting_approval" ? 4 : Math.max(0, FILL.findIndex(([k]) => k === app.phase));
  return FILL.map(([, label], i) => ({ label, state: i < at ? "done" : i === at ? "doing" : "todo",
    detail: i === at ? (app.status === "awaiting_approval" ? "Nothing is sent until you press Approve" : app.log?.[app.log.length - 1]) : undefined }));
}

/** Copy text, and say "Copied" on the button for a moment. */
function useCopy() {
  const [done, setDone] = useState("");
  useEffect(() => { if (!done) return; const t = setTimeout(() => setDone(""), 1600); return () => clearTimeout(t); }, [done]);
  return { done, copy: async (key: string, text: string) => { try { await navigator.clipboard.writeText(text); setDone(key); } catch { setDone(""); } } };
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
    <Button size="sm" variant="ghost" onClick={() => copy(k, text)} aria-label={`Copy ${what}`}><Icon name={done === k ? "check" : "file"} size={16} />{done === k ? "Copied" : "Copy"}</Button>
  );
  return (
    <section className={s.mail} aria-labelledby={`mail-${id}`}>
      <div className={s.turnHead}>
        <span className={s.badge}><Icon name="mail" size={24} /></span>
        <div>
          <h3 id={`mail-${id}`}>This job takes applications by email</h3>
          <p>Send it to <b>{e.to}</b> from your own email. Jia drafts it; you attach your CV and press send.</p>
        </div>
      </div>
      {!e.drafted ? (
        busy ? <Working label={label} /> : (
          <div className={s.actions}>
            <Button variant="primary" onClick={draft}><Icon name="sparkle" />Draft the email for me</Button>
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

/** The browser's newest frame. One <img> whose src changes, so the old frame stays until the new one loads. */
function LiveView({ app, company }: { app: Application; company: string }) {
  const shot = app.screens?.[app.screens.length - 1];
  const running = app.status === "filling";
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className={s.live}>
        {shot ? <img src={fileUrl(shot)} alt={`${running ? "Live view" : "Last frame"} of the ${company} site in Jia's browser`} />
          : <div className={s.placeholder}><span className="spin" aria-hidden />Starting the browser…</div>}
        <span className={s.tag}>{running ? <><span className={s.dot} aria-hidden />Live</> : "Last frame"}</span>
      </div>
      {app.log?.length > 0 && <ol className="log" aria-live="polite" aria-label="What Jia did">{app.log.map((l, i) => <li key={i}>{l}</li>)}</ol>}
    </div>
  );
}

function Detail({ id, app }: { id: string; app: Application }) {
  const { act, notReady, state } = useJia();
  const [err, setErr] = useState("");
  const drafting = (app.status === "draft" && !app.cover_letter && !!state?.busy);
  const draftLabel = useCycle([`Tailoring your CV to ${app.job.company}…`, "Writing the cover letter…", "Checking every claim against your CV…",
    "Answering the usual application questions…", "Rendering the PDF and DOCX…"], drafting, 3000);
  const [letter, setLetter] = useState(app.cover_letter);
  const [answers, setAnswers] = useState(app.answers);
  const [confirm, setConfirm] = useState(false);
  const { done, copy } = useCopy();
  useEffect(() => { setLetter(app.cover_letter); setAnswers(app.answers); }, [app.cover_letter, app.answers]);
  const job = app.job;
  const link = app.apply_url || job.url;
  const hasPack = !!app.cover_letter;
  const isEmail = !!app.email?.to;
  const calm = selfServe(app);
  const everything = [letter && `Cover letter\n\n${letter}`, ...answers.map((a) => `${a.field}\n${a.value}`)].filter(Boolean).join("\n\n");
  const [label, tone] = calm ? STATUS.manual : STATUS[app.status] ?? [app.status, "neutral"];
  const sent = ["submitted", "interview", "offer", "rejected"].includes(app.status);

  const setStatus = (st: AppStatus) => act(() => api.applyStatus(id, st), { onError: setErr });
  const fill = () => { setErr(""); return act(() => api.applyFill(id), { onError: (m) => setErr(`Auto-fill didn't start. ${m}`) }); };
  const yourself = async () => { await setStatus("manual"); if (link && !isEmail) window.open(link, "_blank", "noopener"); };

  const openBtn = link && (
    <a className="btn primary lg" href={link} target="_blank" rel="noopener noreferrer"><Icon name="ext" />Open the listing</a>
  );
  const copyAll = everything && (
    <Button size="lg" onClick={() => copy("all", everything)}><Icon name={done === "all" ? "check" : "file"} />{done === "all" ? "Copied" : "Copy my answers"}</Button>
  );
  const fields = [...(letter ? [{ field: "Cover letter", value: letter }] : []), ...answers];

  return (
    <motion.section key={id} className="card pad-lg stack" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={spring} aria-labelledby="ad-h">
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <Logo job={job} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="ad-h" className="h4">{job.title}</h2>
          <div className="small">{job.company} · {job.location}</div>
        </div>
        <span className={`pill ${tone}`}>{label}</span>
      </div>
      {(err || (app.status === "failed" && app.error && !calm)) && (
        <p className="small" role="alert" style={{ color: "var(--amber-ink)", margin: 0 }}><Icon name="alert" size={14} /> {err || app.error}</p>
      )}
      {drafting && <Working label={draftLabel} />}

      {app.status === "filling" && <><StepLoader title={`Auto-filling ${job.company}`} steps={fillSteps(app)} /><LiveView app={app} company={job.company} /></>}

      {app.status === "awaiting_approval" && (
        <>
          <motion.div initial={{ scale: 0.98, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className={`${s.turn} ${s.ok}`}>
            <div className={s.turnHead}>
              <span className={s.badge}><Icon name="check" size={24} /></span>
              <div><h3>Jia filled the form and stopped</h3><p>Check the frame below. Nothing is sent until you approve.</p></div>
            </div>
            <div className={s.actions}>
              <Button variant="go" size="lg" onClick={() => setConfirm(true)}><Icon name="check" />Approve &amp; submit</Button>
              <Button size="lg" onClick={yourself}>I&apos;ll submit myself</Button>
            </div>
          </motion.div>
          <LiveView app={app} company={job.company} />
        </>
      )}

      {isEmail && hasPack && !sent && <EmailDraft id={id} app={app} />}

      {calm && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={spring} className={s.turn} role="status">
          <div className={s.turnHead}>
            <span className={s.badge}><Icon name="send" size={24} /></span>
            <div>
              <h3>{app.stop ? "This listing doesn't support auto-fill" : isEmail ? "Your turn to send it" : "Your turn to apply"}</h3>
              <p>{app.stop ? "Fill it in yourself using the answers Jia prepared." : isEmail ? "Send the email from your own inbox, then tell Jia." : "Open the listing, paste from your pack, and press submit yourself."}</p>
            </div>
          </div>
          <div className={s.actions}>
            {!isEmail && openBtn}{copyAll}
            <Button variant="go" size="lg" onClick={() => setStatus("submitted")}><Icon name="check" />I submitted it</Button>
          </div>
          {fields.length > 0 && (
            <div className={s.copies} role="group" aria-label="Copy one answer">
              {fields.map((f, i) => (
                <button key={f.field} type="button" className="chip" onClick={() => copy(`f${i}`, f.value)} aria-label={`Copy: ${f.field}`}>
                  <Icon name={done === `f${i}` ? "check" : "file"} size={14} />{done === `f${i}` ? "Copied" : f.field}
                </button>
              ))}
            </div>
          )}
        </motion.div>
      )}

      {(app.status === "draft" || (app.status === "failed" && !calm)) && !drafting && (
        <div className="stack" style={{ gap: 8 }}>
          <div className={s.actions}>
            {!hasPack ? (
              <Button variant="primary" size="lg" onClick={async () => { setErr(""); await act(() => api.applyPrepare([id]), { onError: setErr }); }}><Icon name="sparkle" />Draft again</Button>
            ) : isEmail ? (
              <Button variant="go" size="lg" onClick={() => setStatus("submitted")}><Icon name="check" />I sent it</Button>
            ) : notReady.has("/api/v2/apply/fill") ? <span className="small">Auto-fill is coming online.</span> : link && (
              <Button variant="primary" size="lg" onClick={fill}><Icon name="sparkle" />{app.status === "failed" ? "Try auto-fill again" : "Try auto-fill"}</Button>
            )}
            {hasPack && !isEmail && <Button size="lg" onClick={yourself}>I&apos;ll apply myself</Button>}
          </div>
          {hasPack && !isEmail && link && (
            <p className={s.note}><Icon name="info" size={14} />Auto-fill works only on some simple application forms. Many sites (logins, captchas, portals like Workday) need you to fill them in yourself; your answers below are ready to copy. It always stops before submit.</p>
          )}
        </div>
      )}

      {sent && (
        <div className={`${s.turn} ${s.ok}`}>
          <div className={s.turnHead}>
            <span className={s.badge}><Icon name="send" size={24} /></span>
            <div><h3>{app.status === "submitted" ? `Sent to ${job.company}` : label}</h3><p>Keep this up to date as you hear back.</p></div>
          </div>
          <div className={s.track} role="group" aria-label="Update status">
            {(["submitted", "interview", "offer", "rejected"] as AppStatus[]).map((st) => (
              <button key={st} className="chip" aria-pressed={app.status === st} onClick={() => setStatus(st)}>{STATUS[st][0]}</button>
            ))}
          </div>
        </div>
      )}

      {hasPack && (
        <div className={s.pack}>
          <div className={s.packHead}>
            <h3>Your application pack</h3>
            {copyAll && app.status !== "manual" && <Button size="sm" variant="ghost" onClick={() => copy("all", everything)}><Icon name={done === "all" ? "check" : "file"} size={16} />{done === "all" ? "Copied" : "Copy everything"}</Button>}
          </div>
          <div className={s.files}>
            {app.files?.pdf && <a className={s.file} href={fileUrl(app.files.pdf)} download><span><Icon name="download" /></span><span>Tailored CV<small>PDF</small></span></a>}
            {app.files?.docx && <a className={s.file} href={fileUrl(app.files.docx)} download><span><Icon name="download" /></span><span>Tailored CV<small>Word</small></span></a>}
            {letter && <a className={s.file} href={`data:text/plain;charset=utf-8,${encodeURIComponent(letter)}`} download={`Cover letter - ${job.company}.txt`}><span><Icon name="download" /></span><span>Cover letter<small>Text</small></span></a>}
            {app.status !== "manual" && link && <a className={s.file} href={link} target="_blank" rel="noopener noreferrer"><span><Icon name="ext" /></span><span>Listing<small>{host(link)}</small></span></a>}
          </div>
          <div className={s.qa}>
            <div className={s.row}><label htmlFor="cl">Cover letter</label>
              <Button size="sm" variant="ghost" onClick={() => copy("cl", letter)}><Icon name={done === "cl" ? "check" : "file"} size={16} />{done === "cl" ? "Copied" : "Copy"}</Button></div>
            <textarea id="cl" className="textarea" style={{ minHeight: 220 }} value={letter} onChange={(e) => setLetter(e.target.value)} />
          </div>
          {answers.map((a, i) => (
            <div key={i} className={s.qa}>
              <div className={s.row}><label htmlFor={`an-${i}`}>{a.field}</label>
                <Button size="sm" variant="ghost" onClick={() => copy(`a${i}`, answers[i].value)} aria-label={`Copy answer: ${a.field}`}>
                  <Icon name={done === `a${i}` ? "check" : "file"} size={16} />{done === `a${i}` ? "Copied" : "Copy"}</Button></div>
              <textarea id={`an-${i}`} className="textarea" style={{ minHeight: 72 }} value={a.value} onChange={(e) => setAnswers((x) => x.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} />
            </div>
          ))}
          <span className="sr-only" aria-live="polite">{done ? "Copied to clipboard" : ""}</span>
        </div>
      )}

      <Sheet open={confirm} onClose={() => setConfirm(false)} title={`Submit to ${job.company}?`}>
        <div className="stack">
          <p className="sub">Jia will press the final submit button on the {job.company} form for <b>{job.title}</b>. This sends your application and can&apos;t be undone.</p>
          <div className="row">
            <Button variant="go" size="lg" onClick={async () => { setConfirm(false); setErr(""); await act(() => api.applySubmit(id), { onError: (m) => setErr(`Not submitted. ${m}`) }); }}>Yes, submit to {job.company}</Button>
            <Button size="lg" onClick={() => setConfirm(false)}>Cancel</Button>
          </div>
        </div>
      </Sheet>
    </motion.section>
  );
}

export function Apply() {
  const { state, act, notReady, pending } = useJia();
  const apps = useMemo(() => state?.applications ?? {}, [state?.applications]);
  const ids = Object.keys(apps);
  const [cur, setCur] = useState(ids[0] ?? "");
  useEffect(() => { if (!cur && ids[0]) setCur(ids[0]); }, [cur, ids]);
  if (!state) return null;
  const targets = state.selected.filter((j) => !apps[j]);
  const byId = Object.fromEntries(state.jobs.map((j) => [j.id, j]));
  return (
    <div className="stack-lg">
      <StageHead eyebrow="Step 8 · Apply" title="Send it, on your terms"
        lead="A tailored pack for each job. Jia can fill the form, and always stops before submit." art={<LanesArt />} />
      {notReady.has("/api/v2/apply/prepare") ? <ComingOnline what="Applications" /> : (
        targets.length > 0 && (
          <div className="card row spread">
            <span className="small">{targets.length} job{targets.length === 1 ? "" : "s"} ready for an application pack: {targets.slice(0, 3).map((t) => byId[t]?.company).filter(Boolean).join(", ")}{targets.length > 3 ? "…" : ""}</span>
            {pending ? <Working label="Queuing your application packs…" /> : <Button variant="primary" onClick={() => act(() => api.applyPrepare(targets))}><Icon name="sparkle" />Prepare applications</Button>}
          </div>
        )
      )}
      <LayoutGroup>
        <div className="lanes" role="list" aria-label="Application status">
          {LANES.map((l) => {
            const items = ids.filter((id) => l.statuses.includes(apps[id].status));
            return (
              <div className="lane" key={l.title} role="listitem">
                <h4><span>{l.title}</span><span className="num">{items.length}</span></h4>
                {items.map((id) => {
                  const a = apps[id];
                  const tag = selfServe(a) ? "Apply yourself" : a.status === "awaiting_approval" ? "Ready to approve"
                    : a.status === "failed" ? "Needs a retry" : ["interview", "offer", "rejected"].includes(a.status) ? STATUS[a.status][0] : "";
                  return (
                    <motion.button layout layoutId={`app-${id}`} transition={spring} key={id} className="lane-card" aria-pressed={cur === id} onClick={() => setCur(id)}>
                      <b>{a.job.company}</b><span className="tiny">{a.job.title}</span>
                      {a.status === "filling" && <span className="tiny row tight"><span className="spin" aria-hidden />filling</span>}
                      {tag && <span className={s.laneTag}>{tag}</span>}
                    </motion.button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </LayoutGroup>
      {cur && apps[cur] ? <Detail key={cur} id={cur} app={apps[cur]} /> : !ids.length && !targets.length && (
        <div className="soon"><p className="h4">Nothing to apply to yet</p><p className="small">Select jobs on the board, then come back here.</p></div>
      )}
    </div>
  );
}
