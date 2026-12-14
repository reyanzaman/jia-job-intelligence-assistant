"use client";
import { AnimatePresence, motion, Reorder, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, fileUrl, NotReadyError, SessionExpiredError, asState } from "@/lib/api";
import { spring } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { CvCheck, CvIssue, CvRating, JiaState, RenderResult, Resume, Template } from "@/lib/types";
import { AtsXrayPanel } from "../graphics/AtsXray";
import { CvRatingPanel } from "../graphics/CvRating";
import { PaperPreview } from "../graphics/PaperPreview";
import { Button } from "../ui/Button";
import { ComingOnline } from "../ui/ComingOnline";
import { Select, Slider, StepLoader, Swatches, useCycle, Working } from "../ui/Controls";
import { Icon } from "../ui/Icon";
import { StageHead } from "../ui/StageHead";

type Field = { k: string; label: string; kind?: "text" | "area" | "list" | "date" | "url"; wide?: boolean };
type ListKey = "work" | "education" | "projects" | "skills" | "languages" | "certificates";
type Errors = Record<string, string>;

const SPECS: Record<ListKey, { title: string; head: string; fields: Field[]; blank: Record<string, unknown> }> = {
  work: { title: "Experience", head: "position", blank: { name: "", position: "", location: "", startDate: "", endDate: "", highlights: [] },
    fields: [{ k: "position", label: "Role" }, { k: "name", label: "Organisation" }, { k: "startDate", label: "Start (e.g. Jun 2025)", kind: "date" }, { k: "endDate", label: "End (or Present)", kind: "date" }, { k: "location", label: "Location", wide: true }, { k: "highlights", label: "Highlights, one per line", kind: "list", wide: true }] },
  education: { title: "Education", head: "institution", blank: { institution: "", studyType: "", area: "", startDate: "", endDate: "", score: "" },
    fields: [{ k: "institution", label: "Institution", wide: true }, { k: "studyType", label: "Degree" }, { k: "area", label: "Field" }, { k: "startDate", label: "Start", kind: "date" }, { k: "endDate", label: "End", kind: "date" }, { k: "score", label: "Grade / CGPA" }] },
  projects: { title: "Projects", head: "name", blank: { name: "", description: "", url: "", highlights: [], keywords: [] },
    fields: [{ k: "name", label: "Name" }, { k: "url", label: "Link", kind: "url" }, { k: "description", label: "Description", kind: "area", wide: true }, { k: "highlights", label: "Highlights, one per line", kind: "list", wide: true }, { k: "keywords", label: "Tools, one per line", kind: "list", wide: true }] },
  skills: { title: "Skills", head: "name", blank: { name: "", keywords: [] },
    fields: [{ k: "name", label: "Group (e.g. Data)" }, { k: "keywords", label: "Skills, one per line", kind: "list", wide: true }] },
  languages: { title: "Languages", head: "language", blank: { language: "", fluency: "" }, fields: [{ k: "language", label: "Language" }, { k: "fluency", label: "Fluency" }] },
  certificates: { title: "Certificates", head: "name", blank: { name: "", issuer: "", date: "", url: "" },
    fields: [{ k: "name", label: "Name" }, { k: "issuer", label: "Issuer" }, { k: "date", label: "Date", kind: "date" }, { k: "url", label: "Link", kind: "url" }] },
};
// Mirrors unlockd/resume.py PRESETS: each design's own font and accent. "designed" ones read less reliably in ATS portals.
const DESIGNS: { id: Template; name: string; hint: string; font: string; accent: string; designed?: boolean }[] = [
  { id: "classic", name: "Classic", hint: "Centred serif, ruled headings", font: "Georgia", accent: "#1f3a5f" },
  { id: "modern", name: "Modern", hint: "Colour band header", font: "Segoe UI", accent: "#1d4ed8" },
  { id: "compact", name: "Compact", hint: "Dense, fits one page", font: "Arial", accent: "#0f766e" },
  { id: "elegant", name: "Elegant", hint: "Light serif, centred", font: "Garamond", accent: "#7a2e3a" },
  { id: "studio", name: "Studio", hint: "Tinted sidebar, skill tags", font: "Trebuchet MS", accent: "#0f766e", designed: true },
  { id: "bold", name: "Bold", hint: "Dark header band, big headings", font: "Segoe UI", accent: "#b45309", designed: true },
  { id: "editorial", name: "Editorial", hint: "Refined serif, pull-quote summary", font: "Georgia", accent: "#7a2e3a", designed: true },
];
const BUILD = ["Reading your profile", "Matching it to the job", "Writing your bullets", "Laying out your pages"];
const FONTS = [
  { value: "Georgia", label: "Georgia", hint: "Serif · classic" }, { value: "Garamond", label: "Garamond", hint: "Serif · refined" },
  { value: "Times New Roman", label: "Times New Roman", hint: "Serif · formal" }, { value: "Arial", label: "Arial", hint: "Sans · neutral" },
  { value: "Segoe UI", label: "Segoe UI", hint: "Sans · modern" }, { value: "Trebuchet MS", label: "Trebuchet MS", hint: "Sans · friendly" },
];
const ACCENTS = ["#1f3a5f", "#1d4ed8", "#0f766e", "#7a2e3a", "#5848e0", "#b45309", "#be185d", "#334155"];
const SECTION_NAMES: Record<string, string> = { basics: "Basics", ats: "ATS check", summary: "Summary", work: "Experience", projects: "Projects", education: "Education", skills: "Skills", languages: "Languages", certificates: "Certificates" };
const DRAFT = "jia-cv-draft"; // unsaved edits survive a failed save or a reload (this tab only)

// ---- validation (inline, before export)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s().-]+$/;
const URL_RE = /^(https?:\/\/)?([\w-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i;
const DATE_RE = /^(\d{4}(-\d{1,2})?|\d{1,2}\/\d{4}|(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s+\d{4}|present|current|now|ongoing|expected\s+.+)$/i;
function validate(cv: Resume): Errors {
  const e: Errors = {};
  const b = cv.basics;
  if (!b.name?.trim()) e["b-name"] = "Add your full name: it's the first thing a recruiter reads.";
  if (!b.email?.trim()) e["b-email"] = "Add an email so recruiters can reach you.";
  else if (!EMAIL.test(b.email.trim())) e["b-email"] = "That doesn't look like an email (name@example.com).";
  const digits = (b.phone ?? "").replace(/\D/g, "").length;
  if (b.phone?.trim() && (!PHONE.test(b.phone.trim()) || digits < 7 || digits > 15)) e["b-phone"] = "Use 7–15 digits with spaces, + or - (e.g. +60 12-345 6789).";
  if (b.url?.trim() && !URL_RE.test(b.url.trim())) e["b-url"] = "Use a web address like you.dev or https://you.dev.";
  for (const k of Object.keys(SPECS) as ListKey[]) {
    ((cv as unknown as Record<string, Record<string, unknown>[]>)[k] ?? []).forEach((it, i) => {
      for (const f of SPECS[k].fields) {
        const v = String(it[f.k] ?? "").trim();
        if (!v) continue;
        if (f.kind === "date" && !DATE_RE.test(v)) e[`${k}-${i}-${f.k}`] = "Use a date like 2025, 2025-06, Jun 2025 or Present.";
        if (f.kind === "url" && !URL_RE.test(v)) e[`${k}-${i}-${f.k}`] = "Use a web address like github.com/you/project.";
      }
      const head = String(it[SPECS[k].head] ?? "").trim();
      if (!head && Object.values(it).some((v) => (Array.isArray(v) ? v.some((x) => String(x).trim()) : String(v ?? "").trim())))
        e[`${k}-${i}-${SPECS[k].head}`] = "This entry needs a name.";
    });
  }
  return e;
}

function why(e: unknown): string {
  if (e instanceof SessionExpiredError) return "Your session expired. Reload the page to start a fresh one.";
  if (e instanceof NotReadyError) return "That part of Jia isn't switched on yet.";
  if (e instanceof ApiError) return e.message;
  if (e instanceof TypeError) return "Jia's server didn't answer. Check your connection and try again.";
  return e instanceof Error && e.message ? e.message : "Something went wrong.";
}

const clean = (r: Resume): Resume => {
  const trimList = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : v]));
  const out = { ...r } as unknown as Record<string, unknown>;
  for (const k of Object.keys(SPECS)) out[k] = ((r as unknown as Record<string, Record<string, unknown>[]>)[k] ?? []).map(trimList);
  return out as unknown as Resume;
};
const readDraft = (): Resume | null => { try { const s = sessionStorage.getItem(DRAFT); return s ? JSON.parse(s) as Resume : null; } catch { return null; } };
const writeDraft = (r: Resume | null) => { try { if (r) sessionStorage.setItem(DRAFT, JSON.stringify(r)); else sessionStorage.removeItem(DRAFT); } catch { /* storage full or blocked: the edit still lives in memory */ } };

function Problem({ msg, onRetry }: { msg: string; onRetry?: () => void }) {
  return (
    <motion.div className="cv-alert" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}>
      <Icon name="alert" size={16} /><span>{msg}</span>
      {onRetry && <Button size="sm" onClick={onRetry}><Icon name="reset" size={14} />Try again</Button>}
    </motion.div>
  );
}

function Input({ f, value, onChange, id, err }: { f: Field; value: unknown; onChange: (v: unknown) => void; id: string; err?: string }) {
  const a = { id, "aria-invalid": err ? true : undefined, "aria-describedby": err ? `${id}-err` : undefined };
  if (f.kind === "list") return <textarea {...a} className={`textarea${err ? " invalid" : ""}`} style={{ minHeight: 88 }} value={((value as string[]) ?? []).join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} />;
  if (f.kind === "area") return <textarea {...a} className={`textarea${err ? " invalid" : ""}`} style={{ minHeight: 72 }} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
  return <input {...a} className={`input${err ? " invalid" : ""}`} inputMode={f.kind === "url" ? "url" : undefined} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
}

const FieldErr = ({ id, err }: { id: string; err?: string }) => err ? <p className="err" id={`${id}-err`}>{err}</p> : null;

/** A collapsible editor section: a real button with aria-expanded, an animated chevron, and a height animation
 *  (instant under prefers-reduced-motion). The body unmounts when closed, so jump() opens it before focusing. */
function Fold({ k, title, count, bad, open, onToggle, children }: { k: string; title: string; count?: number; bad?: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const t = reduce ? { duration: 0 } : spring;
  return (
    <div className="cv-fold" id={`sec-${k}`}>
      <h3 className="cv-fold-h">
        <button type="button" aria-expanded={open} aria-controls={open ? `sec-${k}-body` : undefined} onClick={onToggle}>
          <span className="cv-fold-t">{title}</span>
          {count != null && <span className="tiny num">{count}</span>}
          {bad ? <span className="pill warn">{bad} to fix</span> : null}
          <motion.span className="cv-chev" aria-hidden animate={{ rotate: open ? 180 : 0 }} transition={t}><Icon name="chevron" size={18} /></motion.span>
        </button>
      </h3>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="body" id={`sec-${k}-body`} className="cv-fold-body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }} transition={t}>
            <div className="stack">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ListEditor({ k, items, onChange, errs, open, onToggle, bad }: { k: ListKey; items: Record<string, unknown>[]; onChange: (v: Record<string, unknown>[]) => void; errs: Errors; open: boolean; onToggle: () => void; bad: number }) {
  const spec = SPECS[k];
  const move = (i: number, d: number) => { const n = [...items]; const [x] = n.splice(i, 1); n.splice(i + d, 0, x); onChange(n); };
  return (
    <Fold k={k} title={spec.title} count={items.length} bad={bad} open={open} onToggle={onToggle}>
        {items.map((it, i) => (
          <motion.div key={i} className="item" layout="position" transition={spring}>
            <div className="item-head">
              <b>{String(it[spec.head] || `New ${spec.title.toLowerCase().replace(/s$/, "")}`)}</b>
              <Button size="sm" icon variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={16} /></Button>
              <Button size="sm" icon variant="ghost" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={16} /></Button>
              <Button size="sm" icon variant="ghost" aria-label="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></Button>
            </div>
            <div className="grid-2" style={{ gap: 8 }}>
              {spec.fields.map((f) => {
                const id = `${k}-${i}-${f.k}`;
                return (
                  <div className="field" key={f.k} style={f.wide ? { gridColumn: "1 / -1" } : undefined}>
                    <label htmlFor={id} style={{ fontWeight: 500 }}>{f.label}</label>
                    <Input id={id} f={f} err={errs[id]} value={it[f.k]} onChange={(v) => onChange(items.map((x, j) => j === i ? { ...x, [f.k]: v } : x))} />
                    <FieldErr id={id} err={errs[id]} />
                  </div>
                );
              })}
            </div>
          </motion.div>
        ))}
        <Button size="sm" onClick={() => onChange([...items, { ...spec.blank }])}><Icon name="plus" size={16} />Add {spec.title.toLowerCase().replace(/s$/, "")}</Button>
    </Fold>
  );
}

/** Optional photo: checked here for a quick answer, then validated, cropped and re-encoded by the server. */
function PhotoField({ photo, onDone }: { photo?: string; onDone: (s: JiaState) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<JiaState>) => {
    setBusy(true); setErr("");
    try { onDone(await fn()); } catch (e) { setErr(why(e)); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/^image\/(jpeg|png)$/.test(f.type)) { setErr("Please choose a JPG or PNG photo."); return; }
    if (f.size > 3_000_000) { setErr("That photo is over 3 MB. Please choose a smaller one."); return; }
    void run(() => api.resumePhoto(f));
  };
  return (
    <div className="cv-photo">
      <div className="cv-photo-frame">{photo ? <img src={fileUrl(photo.split("/").pop() ?? "")} alt="Your CV photo" /> : <Icon name="user" size={28} />}</div>
      <div className="cv-photo-text">
        <span className="label">Photo <span className="opt">optional</span></span>
        <div className="row tight">
          <Button size="sm" onClick={() => input.current?.click()} disabled={busy}><Icon name="image" size={16} />{photo ? "Change photo" : "Add photo"}</Button>
          {photo && <Button size="sm" variant="ghost" onClick={() => void run(api.resumePhotoRemove)} disabled={busy}><Icon name="trash" size={16} />Remove photo</Button>}
          {busy && <Working label="Saving photo…" />}
        </div>
        <p className="tiny cv-photo-note"><Icon name="info" size={14} />JPG or PNG, up to 3 MB. Every design places it to suit its layout. A photo is optional: some employers and most hiring systems prefer CVs without one.</p>
        {err && <p className="err" role="alert">{err}</p>}
        <input ref={input} type="file" accept="image/jpeg,image/png" hidden aria-label="Choose a photo" onChange={(e) => pick(e.target.files?.[0])} />
      </div>
    </div>
  );
}

/** The checks beside the preview (resume.check on the server): errors block export, warnings don't. */
function Issues({ check, pending, onJump }: { check?: CvCheck | null; pending: boolean; onJump: (i: CvIssue) => void }) {
  const [open, setOpen] = useState(true);
  if (!check) return null;
  const { errors, warnings, issues } = check;
  return (
    <section className={`cv-issues${errors ? " bad" : warnings ? " meh" : " ok"}`} aria-labelledby="cv-issues-h">
      <div className="cv-issues-head">
        <Icon name={errors ? "alert" : warnings ? "info" : "check"} size={16} />
        <h2 id="cv-issues-h" aria-live="polite">
          {errors ? `${errors} error${errors > 1 ? "s" : ""} to fix` : "No errors"}
          {warnings ? <span className="cv-issues-w"> · {warnings} warning{warnings > 1 ? "s" : ""}</span> : null}
        </h2>
        {pending && <Working label="Checking…" />}
        {issues.length > 0 && (
          <Button size="sm" variant="ghost" className="cv-issues-tog" aria-expanded={open} aria-controls="cv-issues-list" onClick={() => setOpen((o) => !o)}>
            {open ? "Hide" : "Show"}<Icon name="chevron" size={14} className={open ? "flip" : undefined} />
          </Button>
        )}
      </div>
      {open && issues.length > 0 && (
        <ul id="cv-issues-list" className="cv-issues-list">
          {issues.map((x, i) => (
            <li key={`${x.id}-${i}`}>
              <button type="button" className={`cv-issue ${x.level}`} onClick={() => onJump(x)}>
                <span className="cv-issue-tag">{x.level === "error" ? "Error" : "Warning"}</span>
                <span className="cv-issue-msg">{x.msg}</span>
                <span className="cv-issue-sec">{SECTION_NAMES[x.section] ?? x.section}<Icon name="chevronRight" size={14} /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The live preview. The first version loads via srcdoc; later versions are swapped into the same document,
 *  so the page never blanks, keeps its scroll position and just fades softly. Scripts stay blocked (sandbox). */
function Paper({ html, updating, bar, cover }: { html: string; updating: boolean; bar?: React.ReactNode; cover?: React.ReactNode }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [first, setFirst] = useState("");
  const latest = useRef("");
  const shown = useRef("");
  const reduce = useReducedMotion();
  const fit = useCallback(() => {
    const f = ref.current, doc = f?.contentDocument;
    if (!f || !doc?.documentElement) return;
    doc.documentElement.style.background = "transparent";
    (doc.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom = String(Math.min(1, f.clientWidth / 830));
  }, []);
  const patch = useCallback((h: string) => {
    const doc = ref.current?.contentDocument;
    if (!doc?.body || h === shown.current) return;
    const next = new DOMParser().parseFromString(h, "text/html");
    doc.head.replaceChildren(...Array.from(next.head.childNodes, (n) => doc.importNode(n, true)));
    doc.body.replaceChildren(...Array.from(next.body.childNodes, (n) => doc.importNode(n, true)));
    shown.current = h;
    fit();
    if (!reduce) doc.body.animate?.([{ opacity: 0.6 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
  }, [fit, reduce]);
  useEffect(() => {
    latest.current = html;
    if (!html) return;
    if (!first) setFirst(html);
    else if (ref.current?.contentDocument?.readyState === "complete") patch(html);
  }, [html, first, patch]);
  useEffect(() => {
    const f = ref.current;
    if (!f) return;
    const ro = new ResizeObserver(fit);
    ro.observe(f);
    return () => ro.disconnect();
  }, [fit, first]);
  return (
    <div className="cv-paper">
      {bar && <div className="cv-bar">{bar}</div>}
      <div className="cv-sheet">
      {first ? (
        <iframe ref={ref} srcDoc={first} sandbox="allow-same-origin" title="CV preview"
          onLoad={() => { shown.current = first; fit(); if (latest.current !== first) patch(latest.current); }} />
      ) : (
        <div className="cv-paper-wait"><Working label="Drawing your CV…" /></div>
      )}
      <AnimatePresence>
        {cover && <motion.div key="cover" className="cv-building" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>{cover}</motion.div>}
        {updating && first && !cover && (
          <motion.span className="cv-paper-badge" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <Working label="Updating preview…" />
          </motion.span>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}

type Save = { s: "idle" | "saving" | "saved" | "error"; msg?: string };
type Problemo = { what: "load" | "tailor" | "render" | "json" | "preview"; msg: string; retry?: () => void } | null;

export function CvBuilder() {
  const { state, notReady, go, setState } = useJia();
  const [cv, setCv] = useState<Resume | null>(state?.resume ?? null);
  const [missing, setMissing] = useState(false);
  const [ver, setVer] = useState(0);
  const [save, setSave] = useState<Save>({ s: "idle" });
  const [files, setFiles] = useState<RenderResult | null>(null);
  const [tailorJob, setTailorJob] = useState(state?.resume?.meta?.job_id ?? "");
  const [busy, setBusy] = useState<"" | "tailor" | "render" | "json">("");
  const [problem, setProblem] = useState<Problemo>(null);
  const [note, setNote] = useState("");
  const [showErrs, setShowErrs] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({ basics: true, summary: true, work: true, projects: true });
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const [html, setHtml] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const dirty = useRef(false);
  const edits = useRef(0);
  const cvRef = useRef(cv);
  cvRef.current = cv;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []); // set on every mount: dev remounts once

  // "Building your CV": the first two steps are quick and timed; "Writing" lasts until the server is done; "Laying out" is the reload.
  const [tStep, setTStep] = useState(0);
  useEffect(() => {
    if (busy !== "tailor") { setTStep(0); return; }
    const a = setTimeout(() => setTStep((s) => Math.max(s, 1)), 2500), b = setTimeout(() => setTStep((s) => Math.max(s, 2)), 6000);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [busy]);

  // Real thumbnails: page one of this student's CV in each design, rendered by the server. Refreshed on open and after tailoring.
  const [thumbs, setThumbs] = useState<Partial<Record<Template, string>>>({});
  const [thumbVer, setThumbVer] = useState(0);
  useEffect(() => {
    if (!cv) return;
    let live = true;
    (async () => {
      for (const d of DESIGNS) {  // one at a time: the server renders PDFs under one lock anyway
        try { const u = await api.resumeThumb(d.id); if (live) setThumbs((t) => { if (t[d.id]) URL.revokeObjectURL(t[d.id]!); return { ...t, [d.id]: u }; }); }
        catch { /* the drawn sketch stays as the fallback */ }
        if (!live) break;
      }
    })();
    return () => { live = false; };
  }, [thumbVer, !!cv]); // eslint-disable-line react-hooks/exhaustive-deps
  const renderLabel = useCycle(["Laying out your pages…", "Embedding the fonts…", "Writing the Word version…", "Running the ATS check…"], busy === "render", 1400);

  // Preview: fetched with X-Passcode and shown via srcdoc. A failed refresh keeps the last good preview.
  useEffect(() => {
    if (!cv) return;
    let live = true;
    setPreviewing(true);
    api.previewHtml()
      .then((h) => { if (live) { setHtml(h); setProblem((p) => (p?.what === "preview" ? null : p)); } })
      .catch((e) => { if (live) setProblem({ what: "preview", msg: `The preview couldn't refresh: ${why(e)}`, retry: () => setVer((v) => v + 1) }); })
      .finally(() => { if (live) setPreviewing(false); });
    return () => { live = false; };
  }, [ver, !!cv]); // eslint-disable-line react-hooks/exhaustive-deps

  // Peer rating: computed in code on the server and cached there by content, so re-fetching after each save is cheap.
  const [rating, setRating] = useState<CvRating | null>(null);
  const [rating404, setRating404] = useState(false);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingErr, setRatingErr] = useState("");
  const [rver, setRver] = useState(0);
  useEffect(() => {
    if (!cv || save.s === "saving" || rating404) return;
    let live = true;
    setRatingBusy(true); setRatingErr("");
    api.rating()
      .then((r) => { if (live) setRating(r); })
      .catch((e) => { if (!live) return; if (e instanceof NotReadyError) setRating404(true); else setRatingErr(`Couldn't measure your CV. ${why(e)}`); })
      .finally(() => { if (live) setRatingBusy(false); });
    return () => { live = false; };
  }, [ver, rver, !!cv]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const r = await api.resume();
      api.state().then((st) => { if (alive.current) setState(st); }).catch(() => {}); // the CV now exists, so the state carries its cv_check
      const draft = readDraft();
      if (draft && JSON.stringify(clean(draft)) !== JSON.stringify(clean(r))) { setCv(draft); dirty.current = true; edits.current++; setNote("Jia restored edits that hadn't been saved yet."); }
      else { writeDraft(null); setCv(r); }
      setMissing(false); setVer((v) => v + 1);
    } catch (e) {
      if (e instanceof NotReadyError) setMissing(true);
      else setProblem({ what: "load", msg: `Couldn't load your CV. ${why(e)}`, retry: () => void load() });
    }
  }, []);
  useEffect(() => { if (!cv) void load(); else { const d = readDraft(); if (d) { setCv(d); dirty.current = true; edits.current++; } } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveNow = useCallback(async (): Promise<boolean> => {
    const r = cvRef.current;
    if (!r || !dirty.current) return true;
    const n = edits.current;
    setSave({ s: "saving" });
    try {
      const st = asState(await api.saveResume(clean(r)));
      if (st && alive.current) setState(st); // carries cv_check, the server's list of problems
      if (edits.current === n) { dirty.current = false; writeDraft(null); }
      if (alive.current) { setSave({ s: "saved" }); setVer((v) => v + 1); }
      return true;
    } catch (e) {
      if (alive.current) setSave({ s: "error", msg: why(e) }); // the edits stay on screen and in the tab's draft
      return false;
    }
  }, []);

  // Debounced auto-save → preview refresh. Every edit is also kept as a draft first, so nothing is lost.
  useEffect(() => {
    if (!cv || !dirty.current) return;
    writeDraft(cv);
    setSave({ s: "saving" });
    const t = setTimeout(() => void saveNow(), 700);
    return () => clearTimeout(t);
  }, [cv, saveNow]);

  const edit = (fn: (r: Resume) => Resume) => { dirty.current = true; edits.current++; setCv((r) => (r ? fn(r) : r)); };
  const meta = cv?.meta;
  const setMeta = (m: Partial<Resume["meta"]>) => edit((r) => ({ ...r, meta: { ...r.meta, ...m } }));
  const jobs = (state?.jobs ?? []).filter((j) => state?.selected.includes(j.id));

  if (missing || notReady.has("/api/v2/resume")) {
    return (
      <div className="stack-lg">
        <StageHead eyebrow="Step 6 · CV" title="Your CV, made to be read" art={<div style={{ display: "grid", placeItems: "center", height: "100%" }}><PaperPreview template="modern" accent="#1d4ed8" width={110} /></div>} />
        <ComingOnline what="The CV builder"><Button onClick={load}>Try again</Button></ComingOnline>
      </div>
    );
  }
  if (!cv || !meta) {
    return (
      <div className="card stack" style={{ placeItems: "center", padding: 48 }}>
        {problem?.what === "load" ? <Problem msg={problem.msg} onRetry={problem.retry} /> : <Working label="Loading your CV…" />}
      </div>
    );
  }

  const errs = validate(cv);
  // Format errors show as you type; "missing" errors only once you try to make the files.
  const valueOf = (id: string) => { const [k, i, f] = id.split("-"); return k === "b" ? (cv.basics as unknown as Record<string, unknown>)[i] : ((cv as unknown as Record<string, Record<string, unknown>[]>)[k]?.[+i]?.[f]); };
  const shownErrs: Errors = showErrs ? errs : Object.fromEntries(Object.entries(errs).filter(([id]) => String(valueOf(id) ?? "").trim()));
  const errCount = Object.keys(errs).length;
  const check = state?.cv_check;
  const blockN = check?.errors || errCount; // the server's checks, or the editor's own while a save is on its way
  const blocked = blockN > 0;
  const sectionErrs = (k: string) => (check?.issues ?? []).filter((x) => x.level === "error" && x.section === k).length;
  /** Open the section, then bring the field (or the section) into view and focus it. */
  const jump = (id: string, section: string) => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (section === "ats") { document.getElementById("ats-xray")?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" }); return; }
    setShowErrs(true);
    setOpen((o) => ({ ...o, [section]: true }));
    setTimeout(() => {
      const el = (id && document.getElementById(id)) || document.querySelector<HTMLElement>(`#sec-${section} button`);
      el?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
      el?.focus({ preventScroll: true });
    }, reduce ? 30 : 380); // after the section's open animation
  };
  const photoDone = (s: JiaState) => {
    setState(s);
    setCv((r) => (r ? { ...r, meta: { ...r.meta, photo: s.resume?.meta.photo } } : r)); // not an edit: the server already has it
    setVer((v) => v + 1); setThumbVer((v) => v + 1);
  };

  const pickDesign = (d: (typeof DESIGNS)[number]) => {
    const old = DESIGNS.find((x) => x.id === meta.template);
    // Bring the design's own font and colour along, unless the user already chose their own.
    setMeta({ template: d.id, ...(!old || meta.font === old.font ? { font: d.font } : {}), ...(!old || meta.accent.toLowerCase() === old.accent ? { accent: d.accent } : {}) });
  };

  const tailor = async () => {
    if (!tailorJob || busy) return;
    setBusy("tailor"); setProblem(null); setNote("");
    try {
      if (!(await saveNow())) throw new Error("Your latest edits couldn't be saved, so Jia didn't tailor yet. Try saving again first.");
      const before = (await api.state()).steps.length;
      await api.tailor(tailorJob);
      const t0 = Date.now();
      for (;;) {
        await new Promise((r) => setTimeout(r, 1200));
        if (!alive.current) return;
        const s = await api.state();
        const last = s.steps[s.steps.length - 1];
        if (!s.busy && s.steps.length > before && last?.state !== "running") {
          setState(s);
          setTStep(3);
          if (last?.state === "error") throw new Error(`Tailoring stopped: ${last.summary || "the AI didn't answer"}.`);
          setNote(last?.summary ? `${last.summary}.` : "Tailored.");
          break;
        }
        if (Date.now() - t0 > 150_000) throw new Error("Tailoring is taking unusually long. Your CV is unchanged; try again in a minute.");
      }
      const r = await api.resume();
      writeDraft(null); dirty.current = false;
      setCv(r); setFiles(null); setVer((v) => v + 1); setThumbVer((v) => v + 1);
    } catch (e) {
      if (alive.current) setProblem({ what: "tailor", msg: why(e), retry: () => void tailor() });
    } finally {
      if (alive.current) setBusy("");
    }
  };

  const render = async () => {
    if (busy) return;
    if (blocked) {
      const first = check?.issues.find((x) => x.level === "error");
      const id = first?.id ?? Object.keys(errs)[0] ?? "";
      jump(id, first?.section ?? (id.startsWith("b-") ? "basics" : id.split("-")[0]));
      return;
    }
    setBusy("render"); setProblem(null);
    try {
      if (!(await saveNow())) throw new Error("Your latest edits couldn't be saved, so the files would be out of date. Try again.");
      const r = await api.render();
      const s = asState(r);
      if (s) setState(s);
      if (!r?.pdf) throw new Error("The files didn't come back. Try again.");
      setFiles(r);
    } catch (e) {
      if (alive.current) setProblem({ what: "render", msg: `Couldn't make your files. ${why(e)}`, retry: () => void render() });
    } finally {
      if (alive.current) setBusy("");
    }
  };

  const exportJson = async () => {
    if (busy || blocked) return;
    setBusy("json"); setProblem(null);
    try {
      await saveNow();
      const b = await api.jsonResume();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(b); a.download = "resume.json"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      setProblem({ what: "json", msg: `Couldn't download the JSON Resume. ${why(e)}`, retry: () => void exportJson() });
    } finally { setBusy(""); }
  };

  const ats = files?.ats != null ? (typeof files.ats === "number" ? files.ats : files.ats.score) : meta.ats;
  const sections = meta.sections?.length ? meta.sections : ["summary", "work", "projects", "education", "skills"];
  const design = DESIGNS.find((d) => d.id === meta.template) ?? DESIGNS[0];

  return (
    <div className="stack-lg">
      <StageHead eyebrow="Step 6 · CV" title="Your CV, made to be read"
        lead="ATS-safe designs for online portals, designed ones for email and print. Edit on the left, see the real PDF layout on the right. Jia never adds a skill you can't back up."
        art={<div style={{ display: "grid", placeItems: "center", height: "100%" }}><PaperPreview template={meta.template} accent={meta.accent} width={110} /></div>} />
      <div className="cv-grid">
        <div className="stack">
          {jobs.length > 0 && (
            <section className="card stack" aria-labelledby="tailor-h">
              <h2 id="tailor-h" className="card-title">Tailor to a job</h2>
              <p className="small" style={{ margin: 0 }}>Jia reorders and rewords your real experience around the job&apos;s keywords. Nothing new is invented.</p>
              <div className="row tight">
                <div style={{ flex: 1, minWidth: 200 }}>
                  <Select label="Job to tailor to" placeholder="Choose a job…" value={tailorJob} onChange={setTailorJob} disabled={busy === "tailor"}
                    options={jobs.map((j) => ({ value: j.id, label: j.title, hint: j.company }))} />
                </div>
                <Button onClick={tailor} disabled={!tailorJob || !!busy}><Icon name="sparkle" />Tailor</Button>
              </div>
              {busy === "tailor" && <Working label={`${BUILD[tStep]}…`} />}
              <AnimatePresence>
                {problem?.what === "tailor" && <Problem key="tailor" msg={problem.msg} onRetry={problem.retry} />}
                {note && !problem && busy !== "tailor" && <motion.p key="note" className="small cv-note" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><Icon name="check" size={14} />{note}</motion.p>}
              </AnimatePresence>
            </section>
          )}

          {(state?.projects?.length ?? 0) > 0 && (
            <section className="card stack" aria-labelledby="pj-cv-h">
              <h2 id="pj-cv-h" className="card-title">From your projects</h2>
              <ul className="cv-pj">
                {state!.projects.map((p) => {
                  const onCv = cv.projects.some((x) => x.name === p.title);
                  const pending = !p.cv_line && !p.error && (!!p.writing || (!p.brief && !!state?.busy));
                  return (
                    <li key={p.id}>
                      <b>{p.title}</b>
                      {pending ? <Working label="Writing your CV line…" />
                        : p.cv_line ? <span className="cv-pj-line">{p.cv_line}</span>
                        : <span className="small">No CV line yet. Open the project to write its plan.</span>}
                      {!pending && p.cv_line && <span className={`pill ${onCv ? "have" : "neutral"}`}>{onCv ? "On your CV" : "Added when you finish it"}</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {!rating404 && <CvRatingPanel rating={rating} loading={ratingBusy} error={ratingErr} onRetry={() => setRver((v) => v + 1)} />}

          <section className="card stack" aria-labelledby="design-h">
            <h2 id="design-h" className="card-title">Design</h2>
            {([false, true] as const).map((designed) => (
              <div key={String(designed)} className="cv-tpl-group">
                <h3 className="cv-tpl-head" id={`tpl-${designed ? "designed" : "ats"}`}>
                  <span className={`pill ${designed ? "brand" : "have"}`}>{designed ? "Designed" : "ATS-safe"}</span>
                  {designed ? "Stand out by email or in print. Hiring software may misread them." : "Best for online portals: hiring software reads every line."}
                </h3>
                <div className="tpl-grid" role="group" aria-labelledby={`tpl-${designed ? "designed" : "ats"}`}>
                  {DESIGNS.filter((d) => !!d.designed === designed).map((d) => (
                    <motion.button type="button" key={d.id} className="tpl cv-tpl" aria-pressed={meta.template === d.id}
                      onClick={() => pickDesign(d)} whileTap={{ scale: 0.97 }}>
                      {thumbs[d.id] ? <img src={thumbs[d.id]} alt="" className="cv-thumb" />
                        : <PaperPreview template={d.id} accent={meta.template === d.id ? meta.accent : d.accent} width="100%" />}
                      <span>{d.name}<small>{d.hint}</small></span>
                    </motion.button>
                  ))}
                </div>
              </div>
            ))}
            <div className="field"><span className="label">Accent colour</span>
              <Swatches label="Accent colour" value={meta.accent} colors={ACCENTS} onChange={(v) => setMeta({ accent: v })} /></div>
            <div className="grid-2" style={{ gap: 12 }}>
              <div className="field"><span className="label">Font</span>
                <Select label="Font" value={FONTS.some((f) => f.value === meta.font) ? meta.font : ""} placeholder={meta.font} onChange={(v) => setMeta({ font: v })} options={FONTS} /></div>
              <div className="field"><span className="label">{design.name} uses <b>{design.font}</b> by default</span>
                <Button size="sm" variant="ghost" onClick={() => setMeta({ font: design.font, accent: design.accent })} disabled={meta.font === design.font && meta.accent.toLowerCase() === design.accent}>
                  <Icon name="reset" size={14} />Reset font and colour</Button></div>
              <div className="field"><span className="label">Text size <span className="opt num">{meta.size} pt</span></span>
                <Slider label="Text size" min={9} max={12} step={0.5} value={meta.size} format={(v) => `${v} points`} onChange={(v) => setMeta({ size: v })} /></div>
              <div className="field"><span className="label">Spacing <span className="opt num">{meta.spacing.toFixed(2)}×</span></span>
                <Slider label="Spacing" min={0.8} max={1.4} step={0.05} value={meta.spacing} format={(v) => `${v.toFixed(2)} times`} onChange={(v) => setMeta({ spacing: Math.round(v * 100) / 100 })} /></div>
            </div>
            <div className="field">
              <span className="label">Section order <span className="opt">drag, or use the arrows</span></span>
              <Reorder.Group axis="y" values={sections} onReorder={(s) => setMeta({ sections: s })} className="stack" style={{ gap: 6, listStyle: "none", margin: 0, padding: 0 }}>
                {sections.map((s, i) => (
                  <Reorder.Item key={s} value={s} className="item" style={{ gridTemplateColumns: "1fr", cursor: "grab", padding: "4px 4px 4px 12px" }}>
                    <div className="item-head">
                      <b style={{ fontWeight: 550 }}>⋮⋮ {SECTION_NAMES[s] ?? s}</b>
                      <Button size="sm" icon variant="ghost" aria-label={`Move ${SECTION_NAMES[s] ?? s} up`} disabled={i === 0} onClick={() => { const n = [...sections]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setMeta({ sections: n }); }}><Icon name="up" size={16} /></Button>
                      <Button size="sm" icon variant="ghost" aria-label={`Move ${SECTION_NAMES[s] ?? s} down`} disabled={i === sections.length - 1} onClick={() => { const n = [...sections]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setMeta({ sections: n }); }}><Icon name="down" size={16} /></Button>
                    </div>
                  </Reorder.Item>
                ))}
              </Reorder.Group>
            </div>
          </section>

          <section className="card stack" aria-labelledby="basics-h">
            <h2 id="basics-h" className="card-title">Your details</h2>
            <div className="cv-folds">
            <Fold k="basics" title="Basics" bad={sectionErrs("basics")} open={!!open.basics} onToggle={() => toggle("basics")}>
            <div className="grid-2" style={{ gap: 12 }}>
              {(["name", "label", "email", "phone", "url"] as const).map((k) => {
                const id = `b-${k}`;
                return (
                  <div className="field" key={k}><label htmlFor={id}>{{ name: "Full name", label: "Headline", email: "Email", phone: "Phone", url: "Website" }[k]}{(k === "name" || k === "email") && <span className="opt"> required</span>}</label>
                    <input id={id} className={`input${shownErrs[id] ? " invalid" : ""}`} aria-invalid={shownErrs[id] ? true : undefined} aria-describedby={shownErrs[id] ? `${id}-err` : undefined}
                      type={k === "email" ? "email" : k === "phone" ? "tel" : "text"} inputMode={k === "url" ? "url" : undefined} autoComplete={{ name: "name", label: "organization-title", email: "email", phone: "tel", url: "url" }[k]}
                      value={cv.basics[k] ?? ""} onChange={(e) => edit((r) => ({ ...r, basics: { ...r.basics, [k]: e.target.value } }))} />
                    <FieldErr id={id} err={shownErrs[id]} /></div>
                );
              })}
              <div className="field"><label htmlFor="b-city">City</label>
                <input id="b-city" className="input" autoComplete="address-level2" value={cv.basics.location?.city ?? ""} onChange={(e) => edit((r) => ({ ...r, basics: { ...r.basics, location: { ...r.basics.location, city: e.target.value } } }))} /></div>
            </div>
            <PhotoField photo={meta.photo} onDone={photoDone} />
            </Fold>
            <Fold k="summary" title="Summary" bad={sectionErrs("summary")} open={!!open.summary} onToggle={() => toggle("summary")}>
              <div className="field"><label htmlFor="b-sum">Summary <span className="opt">one or two lines</span></label>
                <textarea id="b-sum" className="textarea" value={cv.basics.summary ?? ""} onChange={(e) => edit((r) => ({ ...r, basics: { ...r.basics, summary: e.target.value } }))} /></div>
            </Fold>
            {(Object.keys(SPECS) as ListKey[]).map((k) => (
              <ListEditor key={k} k={k} errs={shownErrs} open={!!open[k]} onToggle={() => toggle(k)} bad={sectionErrs(k)}
                items={((cv as unknown as Record<string, Record<string, unknown>[]>)[k]) ?? []} onChange={(v) => edit((r) => ({ ...r, [k]: v }))} />
            ))}
            </div>
          </section>

          <section className="card stack" aria-labelledby="json-h">
            <h2 id="json-h" className="card-title">Take it elsewhere</h2>
            <p className="small" style={{ margin: 0 }}>A JSON Resume file works with any résumé tool that imports the open jsonresume.org format.</p>
            <div className="row">
              <Button onClick={exportJson} disabled={!!busy || blocked} aria-describedby={blocked ? "cv-block-json" : undefined}>{busy === "json" ? <Working label="Preparing the file…" /> : <><Icon name="download" />Download JSON Resume</>}</Button>
            </div>
            {blocked && <p className="small cv-block" id="cv-block-json"><Icon name="lock" size={14} />Fix the {blockN} error{blockN > 1 ? "s" : ""} beside the preview to export.</p>}
          </section>
        </div>

        <div className="preview cv-side">
          <Issues check={check} pending={save.s === "saving"} onJump={(x) => jump(x.id, x.section)} />
          <AnimatePresence>
            {save.s === "error" && <Problem key="save" msg={`Your last edits aren't saved yet: ${save.msg} They're kept in this tab.`} onRetry={() => void saveNow()} />}
            {problem && problem.what !== "load" && (problem.what !== "tailor" || !jobs.length) && <Problem key={problem.what} msg={problem.msg} onRetry={problem.retry} />}
          </AnimatePresence>
          <Paper html={html} updating={previewing && !!html}
            cover={busy === "tailor" ? <StepLoader title={`Building your CV${jobs.find((j) => j.id === tailorJob) ? ` for ${jobs.find((j) => j.id === tailorJob)!.company}` : ""}`}
              steps={BUILD.map((label, i) => ({ label, state: i < tStep ? "done" : i === tStep ? "doing" : "todo",
                detail: i === 2 && tStep === 2 ? "Rewording your real experience; nothing new is invented" : undefined }))} /> : undefined}
            bar={<>
            <span className="cv-bar-state" aria-live="polite">
              <b>Live preview</b>
              {save.s === "saving" ? <Working label="Saving…" /> : save.s === "saved" ? <span className="cv-saved"><Icon name="check" size={14} />Saved</span> : save.s === "error" ? <span className="err">Not saved yet</span> : null}
            </span>
            {ats != null && <span className={`pill ${ats >= 85 ? "have" : ats >= 70 ? "miss" : "warn"} num`} title="How well an applicant tracking system can read the PDF">ATS score {ats}</span>}
          </>} />
          <div className="cv-actions">
            {busy === "render" ? <span className="btn cv-wait"><Working label={renderLabel} /></span>
              : <Button variant={files ? "default" : "primary"} onClick={render} disabled={!!busy || blocked} aria-describedby={blocked ? "cv-block" : undefined}><Icon name="file" />{files ? "Remake PDF + Word" : "Make PDF + Word"}</Button>}
            {files?.pdf && (blocked ? <span className="btn cv-off" aria-disabled="true"><Icon name="download" />PDF</span> : <a className="btn" href={fileUrl(files.pdf)} download><Icon name="download" />PDF</a>)}
            {files?.docx && (blocked ? <span className="btn cv-off" aria-disabled="true"><Icon name="download" />Word</span> : <a className="btn" href={fileUrl(files.docx)} download><Icon name="download" />Word</a>)}
            <Button variant={files ? "primary" : "default"} className="cv-next" onClick={() => go("interview")} disabled={busy === "tailor"}>Continue to interview<Icon name="arrow" /></Button>
          </div>
          {blocked && <p className="small cv-block" id="cv-block" role="status"><Icon name="lock" size={14} />Export is locked until the {blockN} error{blockN > 1 ? "s" : ""} above {blockN > 1 ? "are" : "is"} fixed. Warnings don&apos;t block it.</p>}
          <Button size="sm" variant="ghost" className="cv-xray-link" onClick={() => document.getElementById("ats-xray")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })}>
            <Icon name="down" size={14} />See how a hiring system reads it{files?.xray?.issues?.length ? ` (${files.xray.issues.length} note${files.xray.issues.length > 1 ? "s" : ""})` : ""}</Button>
        </div>
      </div>
      <AtsXrayPanel jobs={jobs} job={tailorJob} refresh={ver} />
    </div>
  );
}
