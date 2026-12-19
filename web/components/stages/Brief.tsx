"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, briefMore, getBriefSummary, sampleCvPage } from "@/lib/api";
import { spring, stagger } from "@/lib/motion";
import { useJia } from "@/lib/store";
import type { BriefSummary, JobType, Place, Prefs, Skill, Step } from "@/lib/types";
import { CvScan } from "../graphics/CvScan";
import { MapRing } from "../graphics/MapRing";
import { JiaAvatar } from "../graphics/JiaAvatar";
import { Button } from "../ui/Button";
import { InfoTip, MultiCombo, NumberField, Select, Slider, StepLoader, Working, type LoadStep } from "../ui/Controls";
import { Icon, type IconName } from "../ui/Icon";
import { Segmented } from "../ui/Segmented";
import { Sheet } from "../ui/Sheet";
import { Switch } from "../ui/Switch";
import { firstName } from "./Jobs";
import { StepList } from "./Search";

/** Required marker: a visible asterisk (hidden from screen readers; the field itself says required). */
const Req = ({ sr }: { sr?: boolean }) => <><span className="req" aria-hidden>*</span>{sr && <span className="sr-only"> (required)</span>}</>;
/** The one "optional" tag every optional field uses. */
const Opt = () => <span className="bf-tag">optional</span>;

const ROLE_PRESETS = ["Software / Backend", "Data analyst", "AI / Machine learning", "Product", "UX / UI design", "Marketing"];
/** Countries the job search can query: keep in step with COUNTRY_CODE in unlockd/jobs.py (the server rejects others). */
const SEARCH_COUNTRIES = ["Malaysia", "Singapore", "Indonesia", "Thailand", "Vietnam", "Philippines", "China", "Hong Kong", "Japan", "India",
  "Pakistan", "Bangladesh", "Australia", "New Zealand", "United Kingdom", "Ireland", "Germany", "Netherlands", "France", "Spain",
  "United States", "Canada", "United Arab Emirates", "South Africa"];
/** Right to work can be anywhere. */
const RIGHTS_COUNTRIES = [...SEARCH_COUNTRIES, "Taiwan", "South Korea", "Sweden", "Switzerland", "Poland", "Italy", "Saudi Arabia", "Qatar",
  "Brazil", "Mexico", "Brunei", "Sri Lanka", "Nigeria", "Egypt", "Turkey"].sort();
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MAX_MB = 8;
const CV_TYPES = [".pdf", ".docx", ".png", ".jpg", ".jpeg", ".webp"];

type LocMode = "here" | "city" | "anywhere";
type Errs = Partial<Record<string, string>>;

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const nextQuarter = () => { const d = new Date(); d.setMonth(d.getMonth() + 3, 1); return ym(d); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DRAFT = "jia-brief-draft";  // the brief form, kept through a reload (this tab only)
const GH = /^(https?:\/\/(www\.)?github\.com\/)?[A-Za-z\d][A-Za-z\d-]{0,38}(\/[\w.-]{1,100})?\/?$/;

function fileProblem(f: File, types: string[]) {
  const ext = f.name.slice(f.name.lastIndexOf(".")).toLowerCase();
  if (!types.includes(ext)) return `${f.name} isn't a ${types.map((t) => t.slice(1).toUpperCase()).join(", ")} file.`;
  if (f.size === 0) return `${f.name} is empty.`;
  if (f.size > MAX_MB * 1e6) return `${f.name} is ${(f.size / 1e6).toFixed(1)} MB; the limit is ${MAX_MB} MB.`;
  return "";
}

function validUrl(s: string) {
  try { const u = new URL(s); return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes("."); } catch { return false; }
}

/** Inline error under a field: announced, and linked from the field with aria-describedby. */
const Err = ({ id, msg }: { id: string; msg?: string }) => (
  <AnimatePresence initial={false}>
    {msg && <motion.p key={msg} id={`${id}-err`} className="err field-err" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}><Icon name="alert" size={14} />{msg}</motion.p>}
  </AnimatePresence>
);

function FileRow({ id, label, hint, file, accept, onFile, err }: { id: string; label: string; hint: string; file: File | null; accept: string; onFile: (f: File | null) => void; err?: string }) {
  return (
    <div className="field">
      <label className={`file-row${err ? " invalid" : ""}`}>
        <Icon name={file ? "check" : "file"} />
        <span><b style={{ fontWeight: 600 }}>{label}</b><Opt /><span className="hint" style={{ display: "block" }}>{hint}</span></span>
        <span className="fname">{file?.name ?? "Choose file"}</span>
        <input id={id} type="file" accept={accept} aria-label={label} aria-invalid={!!err || undefined} aria-describedby={err ? `${id}-err` : undefined}
          onChange={(e) => { onFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      </label>
      {file && <button type="button" className="link-btn" onClick={() => onFile(null)}>Remove {label}</button>}
      <Err id={id} msg={err} />
    </div>
  );
}

/** The parts of the sample brief that don't depend on who the student is. The person (name, city, experience, CV)
 *  is a random fictional student from the server, matched to the first search country. */
const SAMPLE = {
  github: "octocat", // GitHub's own demo account: public and not a real person
  portfolio: "https://example.com",  // reserved demo domain: loads, but holds no real person's data
  skills: "Looker Studio, Google Sheets, Statistics",
  roles: ["Data analyst"], radius: 50, months: 6,  // data-analyst listings reach fillable forms most often
};

export function Brief() {
  const { state, act, pending, refresh } = useJia();
  const reduce = useReducedMotion();
  const p = state?.profile;
  const [phase, setPhase] = useState<"form" | "loading" | "check">(p && p.skills.length ? "check" : "form");

  const [cv, setCv] = useState<File | null>(null);
  const [linkedin, setLinkedin] = useState<File | null>(null);
  const [extra, setExtra] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [github, setGithub] = useState(p?.links?.github ?? "");
  const [portfolio, setPortfolio] = useState(p?.links?.portfolio ?? "");
  const [typedSkills, setTypedSkills] = useState("");
  const [experience, setExperience] = useState("");
  const [roles, setRoles] = useState<string[]>(p?.roles ?? []);
  const [roleText, setRoleText] = useState("");
  const [jobType, setJobType] = useState<JobType>(p?.job_type ?? "internship");
  const [mode, setMode] = useState<LocMode>(p?.anywhere ? "anywhere" : "city");
  const [city, setCity] = useState(p?.location?.label ?? "");
  const [here, setHere] = useState<Place | null>(null);
  const [geoMsg, setGeoMsg] = useState("");
  const [radius, setRadius] = useState(p?.radius_km ?? 40);
  const [countries, setCountries] = useState<string[]>((p?.countries ?? ["Malaysia"]).filter((c) => SEARCH_COUNTRIES.includes(c)));
  const [rights, setRights] = useState<string[]>(p?.work_rights ?? ["Malaysia"]);
  const [sponsor, setSponsor] = useState(false);
  const [remote, setRemote] = useState(p?.remote_ok ?? true);
  const [start, setStart] = useState(p?.start_date && /^\d{4}-\d{2}$/.test(p.start_date) ? p.start_date : nextQuarter());
  const [months, setMonths] = useState<number | null>(p?.months_experience ?? null);
  const [salary, setSalary] = useState<number | null>(p?.salary_min || null);
  const [errs, setErrs] = useState<Errs>({});
  const [tried, setTried] = useState(false);   // show every error only after the first submit
  const [formErr, setFormErr] = useState("");
  const [filling, setFilling] = useState<string>("");  // id of the field the sample is filling now
  const [afterFill, setAfterFill] = useState(0);  // bumped when a fill ends; the check runs on the filled values
  const [nudge, setNudge] = useState(false);       // "Read my brief" pulses to say: you can go
  const [cvFill, setCvFill] = useState<string>("");  // id of the field the CV prefill is typing into now
  const hot = filling || cvFill;
  const [sampleName, setSampleName] = useState("");
  const [sampleCv, setSampleCv] = useState<File | null>(null);  // the sample student's CV, for "Preview CV"
  const [preview, setPreview] = useState(false);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<Step[] | null>(null);
  const cancel = useRef(false);  // "Stop" on the sample fill
  const alive = useRef(true);    // false once the brief screen unmounts
  const staleSteps = useRef("");

  useEffect(() => { if (p?.skills.length && state?.stage === "brief" && phase === "form" && !pending && !filling && !tried) setPhase("check"); }, [p?.skills.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { alive.current = true; return () => { alive.current = false; cancel.current = true; }; }, []);

  // A reload keeps what was typed (and the CV, when it fits): this tab only, cleared by "Start over".
  const [restored, setRestored] = useState(false);  // saving starts only once the draft is back on screen
  useEffect(() => {
    try {
      const d = JSON.parse(sessionStorage.getItem(DRAFT) || "null");
      if (d && phase === "form") {
        setGithub(d.github ?? ""); setPortfolio(d.portfolio ?? ""); setTypedSkills(d.typedSkills ?? ""); setExperience(d.experience ?? "");
        setRoles(d.roles ?? []); setRoleText(d.roleText ?? ""); setJobType(d.jobType ?? "internship"); setMode(d.mode ?? "city");
        setCity(d.city ?? ""); setRadius(d.radius ?? 40); setCountries(d.countries ?? ["Malaysia"]); setRights(d.rights ?? ["Malaysia"]);
        setSponsor(!!d.sponsor); setRemote(d.remote ?? true); if (d.start) setStart(d.start); setMonths(d.months ?? null); setSalary(d.salary ?? null);
        auto.current = d.auto ?? auto.current;
        const f = d.cv as { name: string; type: string; data: string } | undefined;
        if (f) void fetch(f.data).then((r) => r.blob()).then((b) => { if (alive.current) setCv(new File([b], f.name, { type: f.type })); });
      }
    } catch { /* no draft, or storage blocked */ }
    setRestored(true);  // batched with the values above, so the first save already has them
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!restored || phase !== "form") return;
    try {
      const old = JSON.parse(sessionStorage.getItem(DRAFT) || "{}");
      sessionStorage.setItem(DRAFT, JSON.stringify({ github, portfolio, typedSkills, experience, roles, roleText, jobType, mode, city, radius,
        countries, rights, sponsor, remote, start, months, salary, auto: auto.current, cv: cv && old.cv?.name === cv.name ? old.cv : undefined }));
    } catch { /* storage full or blocked: the form still works, it just won't survive a reload */ }
  }, [github, portfolio, typedSkills, experience, roles, roleText, jobType, mode, city, radius, countries, rights, sponsor, remote, start, months, salary, cv, phase, restored]);
  useEffect(() => {  // the CV itself, read once per file (up to ~3 MB fits in the tab's storage)
    if (!restored || !cv || cv.size > 3e6) return;
    const r = new FileReader();
    r.onload = () => { try { const d = JSON.parse(sessionStorage.getItem(DRAFT) || "{}"); d.cv = { name: cv.name, type: cv.type, data: r.result }; sessionStorage.setItem(DRAFT, JSON.stringify(d)); } catch { /* too big for storage */ } };
    r.readAsDataURL(cv);
  }, [cv, restored]);

  // While the brief is read, poll so the loader shows the server's real steps as they happen.
  useEffect(() => {
    if (phase !== "loading") return;
    const t = setInterval(() => void refresh(), 700);
    return () => clearInterval(t);
  }, [phase, refresh]);

  const toggleRole = (r: string) => setRoles((rs) => rs.includes(r) ? rs.filter((x) => x !== r) : rs.length >= 4 ? rs : [...rs, r]);
  const addRole = () => {
    const t = roleText.trim().replace(/\s+/g, " ");
    if (!t) return;
    if (t.length > 80) { setErrs((e) => ({ ...e, roles: "Keep a role under 80 characters." })); return; }
    if (roles.some((r) => r.toLowerCase() === t.toLowerCase())) { setErrs((e) => ({ ...e, roles: `“${t}” is already chosen.` })); return; }
    if (roles.length < 4) setRoles([...roles, t]);
    setRoleText("");
  };

  const pickFile = (key: "cv" | "linkedin" | "extra", set: (f: File | null) => void, types: string[]) => (f: File | null) => {
    const bad = f ? fileProblem(f, types) : "";
    setErrs((e) => ({ ...e, [key]: bad || undefined, docs: undefined }));
    if (!bad) set(f);
  };
  // A CV that is added fills whatever it can of the form at once: only fields still empty, so nothing typed is lost.
  const [reading, setReading] = useState<"" | "busy" | string>("");  // "busy", or what was filled (or why not)
  const auto = useRef({ skills: "", experience: "" });  // values filled from the CV: not sent twice (the CV itself is read)
  const readCv = async (f: File) => {
    setReading("busy");
    try {
      const x = await api.prefill(f);
      if (!alive.current) return;
      const done: string[] = [];
      // Type each value in, one field after another, the way the sample student fills its brief.
      const type = async (id: string, set: (v: string) => void, text: string, label: string) => {
        done.push(label);
        if (reduce) { set(text); return; }
        setCvFill(id);
        document.getElementById(id)?.scrollIntoView({ block: "center", behavior: "smooth" }); await sleep(260);
        const step = Math.max(1, Math.ceil(text.length / 45));  // about 1.3 s a field, however long
        for (let i = step; i < text.length + step; i += step) { if (!alive.current) return; set(text.slice(0, i)); await sleep(28); }
        await sleep(180);
      };
      if (!typedSkills.trim() && x.skills) { auto.current.skills = x.skills; await type("sk", setTypedSkills, x.skills, "skills"); }
      if (!experience.trim() && x.experience) { auto.current.experience = x.experience; await type("exp", setExperience, x.experience, "experience"); }
      if (!github.trim() && x.github) await type("gh", setGithub, x.github, "GitHub");
      if (!portfolio.trim() && x.portfolio) await type("pf", setPortfolio, x.portfolio, "portfolio");
      if (months == null && x.months) {
        done.push("months of experience");
        if (!reduce) { setCvFill("mo"); document.getElementById("mo")?.scrollIntoView({ block: "center", behavior: "smooth" }); await sleep(260); }
        for (let i = reduce ? 18 : 1; i <= 18; i++) { if (!alive.current) return; setMonths(Math.round((x.months * i) / 18)); if (!reduce) await sleep(24); }
      }
      if (x.city && mode === "city" && !city.trim()) {
        await type("city", setCity, x.city, "city");
        const home = SEARCH_COUNTRIES.find((c) => x.city.toLowerCase().includes(c.toLowerCase()));
        if (home && !countries.includes(home) && countries.length < 6) setCountries((cs) => [home, ...cs]);
      }
      setCvFill("");
      setAfterFill((n) => n + 1);  // then: point at what's missing, or at "Read my brief"
      setErrs((e) => ({ ...e, docs: undefined }));
      setReading(done.length ? `Filled ${done.join(", ").replace(/, ([^,]*)$/, " and $1")} from your CV. Check them below.`
        : "Read your CV. Everything it could fill was already filled.");
    } catch (e) {
      setCvFill("");
      if (alive.current) setReading(`${e instanceof Error ? e.message : "JIA couldn't read this CV."} You can still send it: JIA reads it again when you do.`);
    }
  };
  const onCv = (f: File | null) => {
    pickFile("cv", setCv, CV_TYPES)(f);
    if (!f) { setReading(""); return; }
    if (!fileProblem(f, CV_TYPES) && !filling) void readCv(f);  // the sample student fills its own brief
  };

  const locate = () => {
    if (!navigator.geolocation) { setGeoMsg("Your browser can't share a location. Type a city instead."); return; }
    setGeoMsg("Asking your browser…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = +pos.coords.latitude.toFixed(4), lon = +pos.coords.longitude.toFixed(4);
        setHere({ label: `My location (${lat.toFixed(2)}, ${lon.toFixed(2)})`, lat, lon });
        setGeoMsg(""); setErrs((e) => ({ ...e, here: undefined }));
      },
      (e) => setGeoMsg(e.code === 1 ? "Location permission was denied. Type a city instead." : "Couldn't get your location. Type a city instead."),
      { enableHighAccuracy: false, timeout: 10000 },
    );
  };

  // ------------------------------------------------------------------ validation (mirrored server-side in v2._check_brief)
  const validate = (): Errs => {
    const e: Errs = {};
    const now = ym(new Date());
    if (!cv && !linkedin && !extra && !typedSkills.trim() && !experience.trim()) e.docs = "Add a CV, or type your skills or experience, so JIA knows what you can do.";
    const gh = github.trim();
    if (gh && !GH.test(gh)) e.gh = "Use a GitHub username (like octocat) or a github.com link.";
    const pf = portfolio.trim();
    if (pf && !validUrl(pf)) e.pf = "Use a full link that starts with https://";
    if (typedSkills.length > 1000) e.sk = "Keep typed skills under 1,000 characters.";
    const ex = experience.trim();
    if (ex && ex.length < 15) e.exp = "Add a little more detail: the role or project, what you did, and for how long.";
    if (experience.length > 4000) e.exp = "Keep it under 4,000 characters.";
    if (!roles.length) e.roles = "Choose at least one role.";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start)) e.st = "Choose a start month and year.";
    else if (start < now) e.st = "Pick this month or later.";
    if (months != null && (months < 0 || months > 600 || !Number.isInteger(months))) e.mo = "Use a whole number from 0 to 600.";
    if (salary != null && salary < 0) e.sal = "Salary can't be negative.";
    if (mode === "city" && !city.trim()) e.city = "Type a city, or choose Anywhere.";
    if (mode === "city" && city.length > 120) e.city = "That's too long for a place name.";
    if (mode === "here" && !here) e.here = "Tap “Use my current location” first, or type a city.";
    if (!countries.length) e.countries = "Add at least one country to search.";
    else if (countries.some((c) => !SEARCH_COUNTRIES.includes(c))) e.countries = "Pick countries from the list.";
    if (!rights.length) e.rights = "Add at least one country where you can work.";
    return e;
  };
  // Live re-check after the first attempt, so errors clear as the user fixes them.
  const liveErrs = useMemo(() => (tried ? validate() : {}), // eslint-disable-line react-hooks/exhaustive-deps
    [tried, cv, linkedin, extra, typedSkills, experience, github, portfolio, roles, start, months, salary, mode, city, here, countries, rights]);
  const shown: Errs = { ...liveErrs, cv: errs.cv, linkedin: errs.linkedin, extra: errs.extra, ...(errs.roles && !liveErrs.roles ? { roles: errs.roles } : {}) };
  const ORDER: [string, string][] = [["docs", "cv-file"], ["cv", "cv-file"], ["linkedin", "li-file"], ["extra", "ex-file"], ["gh", "gh"], ["pf", "pf"], ["sk", "sk"], ["exp", "exp"],
    ["roles", "role-add"], ["st", "st-m"], ["mo", "mo"], ["sal", "sal"], ["city", "city"], ["here", "here-btn"], ["countries", "countries"], ["rights", "rights"]];
  const errList = ORDER.filter(([k]) => shown[k]);
  const desc = (k: string, id: string) => ({ "aria-invalid": !!shown[k] || undefined, "aria-describedby": shown[k] ? `${id}-err` : undefined });
  const focusField = (id: string) => { const el = document.getElementById(id); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" }); };

  // After a fill: show and scroll to the first thing still missing or wrong; if nothing is, lead to "Read my brief".
  useEffect(() => {
    if (!afterFill) return;
    const found = validate();
    const first = ORDER.find(([k]) => found[k]);
    if (first) { setTried(true); setTimeout(() => focusField(first[1]), 50); return; }
    const go = document.getElementById("brief-go");
    go?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    go?.focus({ preventScroll: true });
    setNudge(true);
    const t = setTimeout(() => setNudge(false), 4500);
    return () => clearTimeout(t);
  }, [afterFill]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------------ "Try with a sample student": fill every field, one after another
  const sample = async () => {
    cancel.current = false;
    setTried(false); setErrs({}); setFormErr("");
    const quick = !!reduce;
    const STOP = Symbol("stop");
    const check = () => { if (cancel.current) throw STOP; };
    const focus = async (id: string) => {
      check();
      setFilling(id);
      if (!quick) { document.getElementById(id)?.scrollIntoView({ block: "center", behavior: "smooth" }); await sleep(260); }
    };
    const type = async (id: string, set: (v: string) => void, text: string, perTick = 1, ms = 28) => {
      await focus(id);
      if (quick) { set(text); return; }
      for (let i = perTick; i < text.length + perTick; i += perTick) { check(); set(text.slice(0, i)); await sleep(ms); }
    };
    const count = async (id: string, set: (v: number) => void, to: number, from = 0, frames = 18) => {
      await focus(id);
      if (quick) { set(to); return; }
      for (let i = 1; i <= frames; i++) { check(); set(Math.round(from + ((to - from) * i) / frames)); await sleep(24); }
    };
    const pop = async <T,>(id: string, set: React.Dispatch<React.SetStateAction<T[]>>, items: T[]) => {
      await focus(id);
      set([]);
      for (const it of items) { check(); if (!quick) await sleep(240); set((xs) => [...xs, it]); }
    };
    const beat = () => (quick || cancel.current ? Promise.resolve() : sleep(180));

    try {
      await focus("cv-file");
      setLinkedin(null); setExtra(null); setSampleName("");
      const country = countries[0] ?? "Malaysia";
      const got = await act(() => api.sample(country), { quiet: true });
      check();
      if (!got) { setFilling(""); return; }  // the toast says why; nothing half-filled
      const who = got.who;
      setSampleName(who.name);
      setCv(got.cv); setSampleCv(got.cv); setErrs((e) => ({ ...e, cv: undefined, docs: undefined }));
      await beat();
      setGithub(""); setPortfolio(""); setTypedSkills(""); setExperience("");
      await type("gh", setGithub, SAMPLE.github, 1, 45);
      await type("pf", setPortfolio, SAMPLE.portfolio, 2);
      await type("sk", setTypedSkills, SAMPLE.skills, 1, 30);
      await type("exp", setExperience, who.experience, 4, 16);
      await beat();
      await pop("role-add", setRoles, SAMPLE.roles);
      await focus("jobtype"); setJobType("internship"); await beat();
      await focus("st-m"); setStart(nextQuarter()); await beat();
      await count("mo", (v) => setMonths(v), SAMPLE.months);
      await count("sal", (v) => setSalary(v || null), who.salary);
      await focus("locmode"); setMode("city"); await beat();
      await type("city", setCity, who.city, 1, 35);
      await count("rad", setRadius, SAMPLE.radius, radius, 24);
      await focus("remote"); setRemote(true); await beat();
      const home = SEARCH_COUNTRIES.includes(who.country) ? who.country : "Malaysia";
      const abroad = home === "Malaysia" ? ["Singapore"] : [];  // a Malaysian student often looks across the causeway too
      await pop("countries", setCountries, [home, ...abroad]);
      await pop("rights", setRights, [home]);
      await focus("sponsor"); setSponsor(abroad.length > 0); await beat();
    } catch (e) { if (e !== STOP) throw e; }
    setFilling("");
    if (!cancel.current) setAfterFill((n) => n + 1);
  };

  // ------------------------------------------------------------------ submit
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(""); setTried(true);
    const found = validate();
    const firstFile = (["cv", "linkedin", "extra"] as const).find((k) => errs[k]);
    if (Object.keys(found).length || firstFile) {
      const first = ORDER.find(([k]) => found[k] || (firstFile && k === firstFile));
      if (first) setTimeout(() => focusField(first[1]), 50);
      return;
    }
    const location: Place | null = mode === "here" ? here : mode === "city" ? { label: city.trim() } : null;
    const prefs: Partial<Prefs> = {
      location, anywhere: mode === "anywhere", radius_km: radius, remote_ok: remote, countries, work_rights: rights,
      needs_sponsorship: sponsor, roles, job_type: jobType, salary_min: salary ?? 0, start_date: start,
      months_experience: months ?? "", has_degree: true, links: { github: github.trim(), portfolio: portfolio.trim() },
    };
    staleSteps.current = JSON.stringify(state?.steps ?? []);
    setResult(null);
    setPhase("loading");
    let msg = "";
    // what came from the CV unchanged isn't sent as typed text too: the CV is read itself (once, cached on the server)
    const sk = cv && typedSkills === auto.current.skills ? "" : typedSkills;
    const ex = cv && experience === auto.current.experience ? "" : experience.trim();
    const r = await act(() => api.brief(prefs, { cv, linkedin, extra }, github.trim(), portfolio.trim(), sk, ex), { onError: (m) => { msg = m; } });
    if (!alive.current) return;
    if (!r) {
      setPhase("form"); setFormErr(msg || "JIA couldn't read your brief. Please retry.");
      setTimeout(() => focusField("brief-go"), 50);
      return;
    }
    setResult(r.steps ?? []);
    await sleep(reduce ? 0 : 900);  // let the finished checklist land before moving on
    setRemoved(new Set()); setTried(false); setPhase("check");
  };

  // ------------------------------------------------------------------ full-size loader driven by the server's live steps
  if (phase === "loading") {
    const polled = state?.steps ?? [];
    const live = result ?? (JSON.stringify(polled) === staleSteps.current ? [] : polled);
    const img = cv && /\.(png|jpe?g|webp)$/i.test(cv.name);
    const plan: { label: string; live?: string; detail?: string }[] = [
      { label: cv || linkedin || extra ? "Uploading your files" : "Sending your brief", detail: mode === "city" && city.trim() ? `and finding ${city.trim()} on the map` : undefined },
      ...(cv ? [{ label: img ? "Reading your CV photo (OCR)" : "Reading your CV", live: "Reading your CV", detail: cv.name }] : []),
      ...(linkedin ? [{ label: "Reading your LinkedIn PDF", live: "Reading your LinkedIn profile", detail: linkedin.name }] : []),
      ...(extra ? [{ label: "Reading your other profile", live: "Reading your profile", detail: extra.name }] : []),
      ...(experience.trim() ? [{ label: "Reading the experience you typed", live: "Reading the experience you typed" }] : []),
      ...(github.trim() ? [{ label: "Scanning your GitHub", live: "Reading your GitHub" }] : []),
      ...(portfolio.trim() ? [{ label: "Reading your portfolio", live: "Reading your portfolio" }] : []),
      { label: "Matching your skills", live: "Matching your skills" },
      { label: "Building your profile", live: "Building your profile" },
    ];
    let open = true; // the first unfinished step is the one in progress
    const steps: LoadStep[] = plan.map((s, i) => {
      const hit = s.live ? live.find((x) => x.label === s.live) : undefined;
      let st: LoadStep["state"] = i === 0 ? (live.length ? "done" : "doing") : hit ? (hit.state === "done" ? "done" : hit.state === "running" ? "doing" : "error") : "todo";
      if (st === "todo" && open && !result) { st = "doing"; }
      if (st === "doing") open = false;
      if (result && st !== "error") st = "done";
      return { label: s.label, detail: hit?.summary || s.detail, state: st };
    });
    return (
      <StepLoader full title={result ? "Got it. Here's what JIA found." : "Reading your brief"} steps={steps}
        note={result ? undefined : "Skills are found by code, not guessed by AI."} />
    );
  }

  if (phase === "check" && p) return <ProfileSummary removed={removed} setRemoved={setRemoved} onEdit={() => setPhase("form")} />;

  return (
    <form className="stack-lg bf-form" onSubmit={submit} noValidate aria-busy={!!hot}>
      <header className="stage-head">
        <div className="stack" style={{ gap: 12 }}>
          <span className="eyebrow">Step 1 · Your brief</span>
          <h1 className="display">Hi, I&apos;m JIA.</h1>
          <p className="lead">Tell me what you can do and where. I&apos;ll find live jobs and your chances.</p>
          <div className="row">
            <Button variant="primary" onClick={sample} disabled={!!filling}>
              {filling ? <Working label={sampleName ? `Filling in ${sampleName}'s brief…` : "Finding a sample student…"} /> : <><Icon name="sparkle" />Try with a sample student</>}
            </Button>
            {filling ? <Button variant="ghost" size="sm" onClick={() => { cancel.current = true; setFilling(""); }}>Stop</Button>
              : <span className="tiny">Fictional: no real personal data.</span>}
          </div>
        </div>
        <div className="art" style={{ display: "grid", placeItems: "center" }}><JiaAvatar mood={filling ? "thinking" : "idle"} size={140} /></div>
      </header>

      <section className="card pad-lg stack" aria-labelledby="docs-h">
        <h2 id="docs-h" className="section-label">Your documents</h2>
        <p className="bf-sec-sub" id="docs-need">Add at least one of: a CV, your skills, or your experience <Req sr /></p>
        <div id="cv-drop" className={`field${hot === "cv-file" ? " filling" : ""}`}>
          <label className={`drop ${over ? "over" : ""} ${cv ? "has" : ""}${shown.cv || shown.docs ? " invalid" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) onCv(f); }}>
            <CvScan scanning={hot === "cv-file" || reading === "busy" || !!cvFill} done={!!cv && reading !== "busy" && !cvFill} size={92} />
            <span className="stack" style={{ gap: 4 }}>
              <span className="h4">{cv ? cv.name : <>Drop your CV here<Req /></>}</span>
              <span className="small">{cv ? `${(cv.size / 1e6).toFixed(1)} MB · ${reading === "busy" ? "reading it now…" : "ready. Tap to swap it."}` : `PDF, Word, or a phone photo of a printed CV (up to ${MAX_MB} MB)`}</span>
            </span>
            <input id="cv-file" type="file" accept={CV_TYPES.join(",")} aria-label="CV file" {...desc(shown.cv ? "cv" : "docs", shown.cv ? "cv-file" : "docs")}
              onChange={(e) => { onCv(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </label>
          {cv && (
            <div className="row" style={{ gap: 8 }}>
              {cv === sampleCv && <Button size="sm" onClick={() => setPreview(true)}><Icon name="file" />Preview {sampleName ? `${sampleName.split(" ")[0]}'s` : "the"} CV</Button>}
              <button type="button" className="link-btn" onClick={() => { setCv(null); setReading(""); }}>Remove CV</button>
            </div>
          )}
          {cv && cv !== sampleCv && reading && (
            <p className="small" role="status">{reading === "busy" ? <Working label="Reading your CV to fill the form…" /> : reading}</p>
          )}
          <Err id="cv-file" msg={shown.cv} />
          <Err id="docs" msg={shown.docs} />
        </div>
        <div className="grid-2">
          <FileRow id="li-file" label="LinkedIn profile" hint="More → Save to PDF on your profile" file={linkedin} accept=".pdf" onFile={pickFile("linkedin", setLinkedin, [".pdf"])} err={shown.linkedin} />
          <FileRow id="ex-file" label="Other profile" hint="Transcript, portfolio PDF, Word file…" file={extra} accept={CV_TYPES.join(",")} onFile={pickFile("extra", setExtra, CV_TYPES)} err={shown.extra} />
        </div>
        <div className="grid-2">
          <div className={`field${hot === "gh" ? " filling" : ""}`}><label htmlFor="gh">GitHub<Opt /></label>
            <input id="gh" className={`input${shown.gh ? " invalid" : ""}`} value={github} onChange={(e) => setGithub(e.target.value)} placeholder="octocat or https://github.com/you/repo" autoComplete="off" maxLength={200} {...desc("gh", "gh")} />
            <Err id="gh" msg={shown.gh} /></div>
          <div className={`field${hot === "pf" ? " filling" : ""}`}><label htmlFor="pf">Portfolio<Opt /></label>
            <input id="pf" className={`input${shown.pf ? " invalid" : ""}`} type="url" inputMode="url" value={portfolio} onChange={(e) => setPortfolio(e.target.value)} placeholder="https://you.dev" maxLength={300} {...desc("pf", "pf")} />
            <Err id="pf" msg={shown.pf} /></div>
        </div>
        <div className={`field${hot === "sk" ? " filling" : ""}`}><label htmlFor="sk">Skills<Req /></label>
          <input id="sk" className={`input${shown.sk ? " invalid" : ""}`} value={typedSkills} onChange={(e) => setTypedSkills(e.target.value)} placeholder="Python, SQL, Excel, Figma" maxLength={1000} {...desc("sk", "sk")} />
          <span className="hint">Separate with commas.</span>
          <Err id="sk" msg={shown.sk} /></div>
        <div className={`field${hot === "exp" ? " filling" : ""}`}>
          <label htmlFor="exp">Experience in your own words<Req /></label>
          <textarea id="exp" className={`textarea${shown.exp ? " invalid" : ""}`} value={experience} onChange={(e) => setExperience(e.target.value)} maxLength={4000} rows={4}
            placeholder={"Part-time tutor (6 months): taught Excel to 12 students\nCampus app (3 months): built with Python, Flask and SQL"} {...desc("exp", "exp")} />
          <span className="hint row spread"><span>One role or project per line.</span><span className="num">{experience.length}/4000</span></span>
          <Err id="exp" msg={shown.exp} />
        </div>
      </section>

      <section className="card pad-lg stack" aria-labelledby="role-h">
        <h2 id="role-h" className="section-label">What you&apos;re looking for</h2>
        <div className={`field${hot === "role-add" ? " filling" : ""}`}>
          <span className="label" id="roles-l">Roles<Req sr /> <span className="opt">choose 1 to 4</span></span>
          <div className="chips" role="group" aria-labelledby="roles-l">
            {[...ROLE_PRESETS, ...roles.filter((r) => !ROLE_PRESETS.includes(r))].map((r) => (
              <motion.button type="button" key={r} className="chip" aria-pressed={roles.includes(r)} onClick={() => { toggleRole(r); setErrs((e) => ({ ...e, roles: undefined })); }}
                whileTap={{ scale: 0.97 }} animate={roles.includes(r) && !reduce ? { scale: [1, 1.08, 1] } : { scale: 1 }} transition={{ duration: 0.25 }}>
                {roles.includes(r) && <Icon name="check" size={14} />}{r}
              </motion.button>
            ))}
          </div>
          <div className="row tight">
            <input id="role-add" className={`input${shown.roles ? " invalid" : ""}`} style={{ flex: 1, minWidth: 180 }} aria-label="Add your own role" value={roleText} maxLength={80}
              onChange={(e) => { setRoleText(e.target.value); setErrs((x) => ({ ...x, roles: undefined })); }} {...desc("roles", "role-add")}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRole(); } }} placeholder={roles.length >= 4 ? "Up to 4 roles" : "Or type your own, e.g. Business analyst"} disabled={roles.length >= 4} />
            <Button onClick={addRole} disabled={!roleText.trim() || roles.length >= 4}>Add</Button>
          </div>
          <Err id="role-add" msg={shown.roles} />
        </div>
        <div className={`field${hot === "jobtype" ? " filling" : ""}`} id="jobtype" tabIndex={-1}>
          <span className="label">Job type<Req /></span>
          <Segmented label="Job type (required)" value={jobType} onChange={setJobType}
            options={[{ value: "internship", label: "Internship" }, { value: "full-time", label: "Full-time" }, { value: "part-time", label: "Part-time" }, { value: "any", label: "Any" }]} />
        </div>
        <div className="grid-3">
          <div className={`field${hot === "st-m" ? " filling" : ""}`}>
            <span className="label" id="st-l">Start date<Req /></span>
            <MonthPicker value={start} onChange={setStart} invalid={!!shown.st} />
            <Err id="st-m" msg={shown.st} />
          </div>
          <div className={`field${hot === "mo" ? " filling" : ""}`}>
            <span className="label row tight" style={{ gap: 4 }}><label htmlFor="mo">Months of experience</label><Opt />
              <InfoTip label="About months of experience">Total months of work experience, including internships, part-time and freelance work. JIA compares it with the years each job asks for.</InfoTip></span>
            <NumberField id="mo" label="Months of experience" value={months} onChange={setMonths} min={0} max={600} placeholder="0" suffix="mo" invalid={!!shown.mo} />
            <Err id="mo" msg={shown.mo} />
          </div>
          <div className={`field${hot === "sal" ? " filling" : ""}`}>
            <span className="label"><label htmlFor="sal">Salary floor</label><Opt /></span>
            <NumberField id="sal" label="Salary floor per month" value={salary} onChange={setSalary} min={0} max={1000000} step={100} placeholder="Any" invalid={!!shown.sal} />
            <span className="hint">Per month, in local currency.</span>
            <Err id="sal" msg={shown.sal} />
          </div>
        </div>
      </section>

      <section className="card pad-lg" aria-labelledby="loc-h">
        <h2 id="loc-h" className="section-label">Where</h2>
        <div className="grid-2" style={{ alignItems: "start", gap: 32 }}>
          <div className="stack">
            <div className={`field${hot === "locmode" ? " filling" : ""}`} id="locmode" tabIndex={-1}>
              <span className="label">Where to look<Req /></span>
              <Segmented label="Where to look (required)" value={mode} onChange={setMode}
                options={[{ value: "here", label: "Current location" }, { value: "city", label: "A city" }, { value: "anywhere", label: "Anywhere" }]} />
            </div>
            {mode === "here" && (
              <div className="stack" style={{ gap: 8 }}>
                <Button id="here-btn" onClick={locate} {...desc("here", "here-btn")}><Icon name="locate" />{here ? "Update my location" : "Use my current location"}</Button>
                <span className="small" aria-live="polite">{geoMsg || here?.label || "Coordinates go only to JIA's server."}</span>
                <Err id="here-btn" msg={shown.here} />
              </div>
            )}
            {mode === "city" && (
              <div className={`field${hot === "city" ? " filling" : ""}`}><label htmlFor="city">City or campus<Req /></label>
                <input id="city" className={`input${shown.city ? " invalid" : ""}`} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Sepang, Malaysia" autoComplete="address-level2" maxLength={120} aria-required="true" {...desc("city", "city")} />
                <Err id="city" msg={shown.city} /></div>
            )}
            {mode !== "anywhere" && (
              <div className={`field${hot === "rad" ? " filling" : ""}`}>
                <label htmlFor="rad">Radius: <span className="num">{radius} km</span></label>
                <Slider id="rad" label="Search radius" value={radius} onChange={setRadius} min={5} max={500} step={5} format={(v) => `${v} kilometres`} />
              </div>
            )}
            <div className={hot === "remote" ? "filling" : ""} id="remote" tabIndex={-1}><Switch checked={remote} onChange={setRemote} label="Remote jobs are OK" /></div>
          </div>
          <div style={{ display: "grid", placeItems: "center" }}><div style={{ width: "100%", maxWidth: 240 }}><MapRing km={radius} anywhere={mode === "anywhere"} /></div></div>
        </div>
        <hr className="divider" />
        <div className="grid-2">
          <div className={`field${hot === "countries" ? " filling" : ""}`}>
            <label htmlFor="countries">Countries to search<Req /> <span className="opt">up to 6</span></label>
            <MultiCombo id="countries" strayMsg="Pick a country from the list." label="Countries to search (required)" values={countries} onChange={setCountries} options={SEARCH_COUNTRIES} max={6} placeholder="Type a country" invalid={!!shown.countries} />
            <Err id="countries" msg={shown.countries} />
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <div className={`field${hot === "rights" ? " filling" : ""}`}>
              <label htmlFor="rights">I have the right to work in<Req /></label>
              <MultiCombo id="rights" strayMsg="Pick a country from the list." label="Countries where you have the right to work (required)" values={rights} onChange={setRights} options={RIGHTS_COUNTRIES} placeholder="Type a country" invalid={!!shown.rights} />
              <Err id="rights" msg={shown.rights} />
            </div>
            <div className={hot === "sponsor" ? "filling" : ""} id="sponsor" tabIndex={-1}><Switch checked={sponsor} onChange={setSponsor} label="I need visa sponsorship elsewhere" /></div>
          </div>
        </div>
      </section>

      <AnimatePresence>
        {tried && errList.length > 0 && (
          <motion.div className="err-summary" role="alert" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}>
            <b><Icon name="alert" size={16} />Fix {errList.length === 1 ? "this" : `these ${errList.length}`} to continue</b>
            <ul>{errList.map(([k, id]) => <li key={k}><button type="button" className="link-btn" onClick={() => focusField(id)}>{shown[k]}</button></li>)}</ul>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="row">
        <Button id="brief-go" className={nudge ? "go-nudge" : undefined} type="submit" variant="primary" size="lg" disabled={!!hot || pending}>Read my brief<Icon name="arrow" /></Button>
        {formErr && <span className="err" role="alert">{formErr}</span>}
      </div>
      <p className="tiny">Your data stays in this demo session and is never used to train AI.</p>
      <CvPreview open={preview} onClose={() => setPreview(false)} name={sampleName} />
    </form>
  );
}

/** Custom month + year picker built from two Selects (no native type=month). Value: "YYYY-MM". */
function MonthPicker({ value, onChange, invalid }: { value: string; onChange: (v: string) => void; invalid?: boolean }) {
  const [y, m] = value.split("-");
  const now = new Date().getFullYear();
  const years = Array.from({ length: 4 }, (_, i) => String(now + i));
  return (
    <div className="month-pick">
      <Select id="st-m" label="Start month (required)" value={m ?? ""} invalid={invalid} onChange={(v) => onChange(`${y || now}-${v}`)}
        options={MONTHS.map((n, i) => ({ value: String(i + 1).padStart(2, "0"), label: n }))} />
      <Select id="st-y" label="Start year (required)" value={years.includes(y) ? y : ""} invalid={invalid} onChange={(v) => onChange(`${v}-${m || "01"}`)}
        options={years.map((v) => ({ value: v, label: v }))} />
    </div>
  );
}


/** The sample student's CV, rendered to an image on the server (PyMuPDF), in a sheet. */
function CvPreview({ open, onClose, name }: { open: boolean; onClose: () => void; name: string }) {
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!open) return;
    let gone = false, made = "";
    setUrl(""); setErr("");
    sampleCvPage(0).then((u) => { made = u; if (gone) URL.revokeObjectURL(u); else setUrl(u); })
      .catch(() => { if (!gone) setErr("Couldn't load the preview. Try the sample again."); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title={name ? `${name}'s CV` : "Sample CV"}>
      <div className="stack" style={{ gap: 12 }}>
        <p className="small">Fictional student. The two-column layout is on purpose: the ATS check flags it.</p>
        {url ? <img className="bf-cv-img" src={url} alt={`${name || "Sample"} CV, page 1: contact, skills and languages on the left; education, projects and experience on the right.`} />
          : err ? <p className="err" role="alert">{err}</p>
          : <div className="bf-cv-wait"><Working label="Rendering the CV…" /></div>}
        <div className="row" style={{ justifyContent: "flex-end" }}><Button variant="primary" onClick={onClose}>Done</Button></div>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ Step 1b: the profile summary (all from state, no AI call)
const TOOLS = new Set(["git", "docker", "kubernetes", "excel", "power bi", "tableau", "figma", "photoshop", "illustrator", "video editing",
  "autocad", "solidworks", "matlab", "ms office", "aws", "azure", "gcp", "linux", "ci/cd", "project management"]);
const SPOKEN = new Set(["mandarin", "bahasa malaysia"]);
// With more than 20 skills, the list folds into these families (each opens to show its sub-skills). Display only.
const FAMILIES: [string, string[]][] = [
  ["Programming languages", ["python", "java", "javascript", "typescript", "c++", "c#", "php", "kotlin", "swift", "golang"]],
  ["Web development", ["web development", "html", "css", "react", "angular", "vue", "node.js", "express", "django", "flask", "fastapi", "spring boot", ".net", "rest api", "graphql"]],
  ["Mobile", ["mobile development", "flutter", "react native", "android", "ios"]],
  ["Data and databases", ["data analysis", "sql", "mysql", "postgresql", "mongodb", "redis", "pandas", "numpy", "statistics", "power bi", "tableau", "etl", "spark", "excel"]],
  ["AI and machine learning", ["artificial intelligence", "machine learning", "deep learning", "pytorch", "tensorflow", "scikit-learn", "nlp", "computer vision", "llm"]],
  ["Cloud and DevOps", ["git", "docker", "kubernetes", "aws", "azure", "gcp", "linux", "ci/cd", "testing"]],
  ["Design and media", ["ui/ux", "figma", "graphic design", "photoshop", "illustrator", "animation", "3d modelling", "video editing"]],
  ["Business and marketing", ["project management", "ms office", "digital marketing", "seo", "social media", "content writing", "sales", "customer service", "accounting", "financial analysis"]],
  ["Engineering and security", ["cybersecurity", "networking", "embedded", "autocad", "solidworks", "matlab"]],
  ["Languages", ["mandarin", "bahasa malaysia"]],
];
const FAM_ICON: Record<string, IconName> = {
  "Programming languages": "code", "Web development": "globe", Mobile: "phone", "Data and databases": "database",
  "AI and machine learning": "sparkle", "Cloud and DevOps": "terminal", "Design and media": "palette", "Business and marketing": "megaphone",
  "Engineering and security": "shield", Languages: "chat", "More skills": "layers",
};
const SOURCES = [
  { label: "CV", cls: "src-cv" }, { label: "GitHub", cls: "src-gh" }, { label: "Your words", cls: "src-words" },
  { label: "Typed", cls: "src-typed" }, { label: "Portfolio", cls: "src-web" }, { label: "Added here", cls: "src-added" },
];
/** Where a skill came from, read from its evidence line (the same prefixes the server writes). */
function source(e: string) {
  const t = (e || "").toLowerCase();
  const pick = (l: string) => SOURCES.find((s) => s.label === l)!;
  if (/^(cv:|linkedin|profile:)/.test(t)) return pick("CV");
  if (/^(github repo|published project|jia course)/.test(t)) return pick("GitHub");
  if (t.startsWith("portfolio")) return pick("Portfolio");
  if (/^(experience:|project:)/.test(t)) return pick("Your words");
  if (t.includes("on the skill check")) return pick("Added here");
  return pick("Typed");
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Skills an entry shows: its text names the skill, or the skill's evidence line comes from it. */
function shows(text: string, skills: Skill[]) {
  const t = text.toLowerCase();
  return skills.filter((s) => {
    const body = s.evidence.split(":").slice(1).join(":").trim().toLowerCase();
    return new RegExp(`(^|[^\\w+#])${esc(s.skill.toLowerCase())}($|[^\\w+#])`).test(t) || (body.length > 12 && t.includes(body.slice(0, 48)));
  });
}
const JOB_TYPES: Record<JobType, string> = { internship: "Internship", "full-time": "Full-time", "part-time": "Part-time", any: "Any job type" };
const monthName = (ym: string | null) => {
  const m = /^(\d{4})-(\d{2})$/.exec(ym ?? "");
  return m ? `${MONTHS[+m[2] - 1].slice(0, 3)} ${m[1]}` : "Flexible";
};

function ProfileSummary({ removed, setRemoved, onEdit }: { removed: Set<string>; setRemoved: React.Dispatch<React.SetStateAction<Set<string>>>; onEdit: () => void }) {
  const { state, act, pending } = useJia();
  const reduce = useReducedMotion();
  const p = state!.profile;
  const [sum, setSum] = useState<BriefSummary | null>(null);
  const [sumTry, setSumTry] = useState(0);  // bumped by Retry; -1 while the last fetch failed
  const [ver, setVer] = useState(0);
  const [known, setKnown] = useState<string[]>([]);
  const [adding, setAdding] = useState("");
  const [addErr, setAddErr] = useState("");
  const [more, setMore] = useState("");
  const [moreErr, setMoreErr] = useState("");
  const [moreOk, setMoreOk] = useState("");
  const [sending, setSending] = useState(false);
  const [searching, setSearching] = useState(false);
  useEffect(() => { api.knownSkills().then(setKnown).catch(() => setKnown([])); }, []);  // suggestions only; typing still works without them
  useEffect(() => {  // the skills below still show without it; GETs already retry 3 times, so a failure offers Retry
    if (sumTry < 0) return;
    let on = true;
    getBriefSummary().then((x) => { if (on) setSum(x); }).catch(() => { if (on) setSumTry(-1); });
    return () => { on = false; };
  }, [ver, sumTry]);
  const kept = p.skills.filter((s) => !removed.has(s.key));
  const have = new Set(p.skills.map((s) => s.skill.toLowerCase()));
  const briefSteps = state?.steps ?? [];

  const add = async (vals: string[]) => {
    const name = (vals[vals.length - 1] ?? "").trim();
    setAddErr("");
    if (name.length < 1 || name.length > 60) { setAddErr("Type a skill name (up to 60 characters)."); return; }
    const existing = p.skills.find((s) => s.skill.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (removed.has(existing.key)) { setRemoved((r) => { const n = new Set(r); n.delete(existing.key); return n; }); return; }
      setAddErr(`${existing.skill} is already on your list.`); return;
    }
    setAdding(name);
    await act(() => api.addSkill(name), { quiet: true, onError: setAddErr });
    setAdding("");
  };
  const toggle = (k: string) => setRemoved((r) => { const n = new Set(r); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const sendMore = async () => {
    const t = more.trim();
    setMoreOk("");
    if (t.length < 3) { setMoreErr("Type a little more first."); return; }
    setMoreErr(""); setSending(true);
    const r = await act(() => briefMore(t), { quiet: true, onError: setMoreErr });
    setSending(false);
    if (!r) return;
    setMore(""); setVer((v) => v + 1);
    setMoreOk([...(r.steps ?? [])].reverse().find((s) => s.label === "Reading what you added")?.summary || "Added to your profile.");
  };
  const search = async () => { setSearching(true); await act(() => api.search([...removed])); setSearching(false); };

  // Skills grouped, each with where it came from; the share of each source drawn as one calm bar.
  const many = p.skills.length > 20;  // a long list folds into families, each with its sub-skills
  const placed = new Set(FAMILIES.flatMap(([, ks]) => ks));
  const groups = many
    ? [...FAMILIES.map(([name, ks]) => ({ name, list: p.skills.filter((s) => ks.includes(s.key)) })),
       { name: "More skills", list: p.skills.filter((s) => !placed.has(s.key)) }]
    : [
      { name: "Technical", list: p.skills.filter((s) => !TOOLS.has(s.key) && !SPOKEN.has(s.key)) },
      { name: "Tools", list: p.skills.filter((s) => TOOLS.has(s.key)) },
      { name: "Languages", list: p.skills.filter((s) => SPOKEN.has(s.key)) },
      { name: "More skills", list: [] },
    ];
  // Other skills on the CV (no job-matching entry yet) sit with the rest, under "More skills".
  const otherCv = (sum?.other_skills ?? []).filter((o) => !have.has(o.toLowerCase()));
  // Spoken languages on the CV that aren't job-matched skills (English, Tamil…) still show, as plain chips.
  const spokenExtra = (sum?.languages ?? []).filter((l) => {
    const t = l.toLowerCase().trim();
    return t && !have.has(t) && !(/^(malay|bahasa (malaysia|melayu))$/.test(t) && have.has("bahasa malaysia"));
  });
  const share = SOURCES.map((s) => ({ ...s, n: kept.filter((k) => source(k.evidence).label === s.label).length })).filter((s) => s.n);
  const edu = sum?.education[0];
  const study = edu ? [edu.degree, edu.school].filter(Boolean).join(" · ") : "";
  const entries = [
    ...(sum?.experience ?? []).map((e, i) => ({ key: `e${i}`, proj: false, title: e.title, meta: [e.org, e.dates].filter(Boolean).join(" · ") || (e.typed ? "In your words" : ""), ev: e.bullets[0] ?? "", text: [e.title, e.org, ...e.bullets].join(" ") })),
    ...(sum?.projects ?? []).map((x, i) => ({ key: `p${i}`, proj: true, title: x.name, meta: x.tech.length ? x.tech.join(", ") : "Project", ev: x.bullets[0] ?? "", text: [x.name, ...x.bullets, ...x.tech].join(" ") })),
  ];
  const initials = (p.name || "You").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const months = p.months_experience ?? sum?.months ?? null;

  return (
    <div className="stack-lg">
      <header className="stage-head">
        <div className="stack" style={{ gap: 12 }}>
          <span className="eyebrow">Step 1 · Your profile</span>
          <h1 className="display">Is this you{firstName(p.name) ? `, ${firstName(p.name)}` : ""}?</h1>
          <p className="lead">Fix anything wrong, then search.</p>
        </div>
        <div className="art" aria-hidden style={{ display: "grid", placeItems: "center" }}><CvScan done size={110} /></div>
      </header>

      <section className="card pad-lg bf-sum" aria-labelledby="who-h">
        <div className="bf-who">
          <div className="bf-mono" aria-hidden>{initials}</div>
          <div>
            <h2 id="who-h">{p.name || "Your profile"}</h2>
            <div className="bf-facts">
              {study && <span><Icon name="file" size={15} />{study}{edu?.dates ? ` (${edu.dates})` : ""}</span>}
              {(sum?.location || p.location?.label) && <span><Icon name="pin" size={15} />{sum?.location || p.location?.label}</span>}
              {months != null && months > 0 && <span><Icon name="sparkle" size={15} />{months} months&apos; experience</span>}
              {p.links?.github && <span><Icon name="github" size={15} /><a href={p.links.github} target="_blank" rel="noreferrer">{p.links.github.replace(/^https?:\/\//, "")}</a></span>}
              {p.links?.portfolio && <span><Icon name="globe" size={15} /><a href={p.links.portfolio} target="_blank" rel="noreferrer">{p.links.portfolio.replace(/^https?:\/\//, "")}</a></span>}
            </div>
          </div>
        </div>

        <div className="bf-grid">
          <div>
            <div className="bf-h"><h3>Experience &amp; projects</h3><small>{entries.length || "None yet"}</small></div>
            {entries.length ? (
              <ul className="bf-tl">
                {entries.map((e, i) => {
                  const sk = shows(e.text, kept);
                  return (
                    <motion.li key={e.key} className={e.proj ? "proj" : ""} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={stagger(i, 0.04)}>
                      <b>{e.title}</b>
                      {e.meta && <span className="meta">{e.proj ? "Project · " : ""}{e.meta}</span>}
                      {e.ev && e.ev !== e.title && <span className="ev">{e.ev}</span>}
                      {sk.length > 0 && <span className="shows" aria-label={`Shows ${sk.map((s) => s.skill).join(", ")}`}>{sk.slice(0, 6).map((s) => <span key={s.key} className="bf-mini">{s.skill}</span>)}</span>}
                    </motion.li>
                  );
                })}
              </ul>
            ) : <p className="bf-empty">{sum ? "No roles or projects yet. Add them below, one per line." : sumTry < 0
                ? <>Couldn&apos;t load this part. <button type="button" className="bf-retry" onClick={() => setSumTry(Date.now())}>Retry</button></> : "Loading…"}</p>}
            {(sum?.certifications.length ?? 0) > 0 && <p className="small" style={{ marginTop: 12 }}><b>Certificates:</b> {sum!.certifications.join(", ")}</p>}
          </div>

          <div>
            <div className="bf-h"><h3>Skills</h3><small aria-live="polite">{kept.length} of {p.skills.length} kept</small></div>
            <div className="bf-bar" aria-hidden>{share.map((s) => <i key={s.label} className={s.cls} style={{ flex: s.n }} />)}</div>
            <div className="bf-legend-row">{share.map((s) => <span key={s.label}><i className={`bf-dot ${s.cls}`} aria-hidden />{s.label} {s.n}</span>)}</div>
            <div style={{ marginTop: 16 }}>
              {groups.map((g) => (g.list.length || (g.name === "Languages" && spokenExtra.length) || (g.name === "More skills" && otherCv.length)) ? (() => {
                const n = g.list.filter((s) => !removed.has(s.key)).length + (g.name === "More skills" ? otherCv.length : 0);
                const chips = (
                  <ul className="bf-skills">
                    {g.list.map((s) => {
                      const off = removed.has(s.key), src = source(s.evidence);
                      return (
                        <li key={s.key}>
                          <span className={`bf-skill${off ? " off" : ""}`}>
                            {s.skill}
                            <span className="src" title={`From: ${src.label}`}><i className={`bf-dot ${src.cls}`} aria-hidden /><span className="sr-only">from {src.label}</span></span>
                            <InfoTip label={`Evidence for ${s.skill}`}>{s.evidence || "No evidence recorded"}</InfoTip>
                            <button type="button" className="x" aria-label={off ? `Keep ${s.skill}` : `Remove ${s.skill}`} onClick={() => toggle(s.key)}>
                              <Icon name={off ? "plus" : "x"} size={14} />
                            </button>
                          </span>
                        </li>
                      );
                    })}
                    {g.name === "Languages" && spokenExtra.map((l) => <li key={l}><span className="bf-skill plain">{l}<span className="src" title="From: CV"><i className="bf-dot src-cv" aria-hidden /><span className="sr-only">from CV</span></span></span></li>)}
                    {g.name === "More skills" && otherCv.map((o) => <li key={o}><span className="bf-skill plain">{o}<span className="src" title="From: CV"><i className="bf-dot src-cv" aria-hidden /><span className="sr-only">from CV</span></span></span></li>)}
                  </ul>
                );
                return many ? (
                  <details className="bf-group bf-fam" key={g.name}>
                    <summary>
                      <span className="bf-fam-ic" aria-hidden><Icon name={FAM_ICON[g.name] ?? "layers"} size={18} /></span>
                      <span className="bf-fam-t"><b>{g.name}</b>
                        <span className="bf-fam-peek">{[...g.list.map((s) => s.skill), ...(g.name === "More skills" ? otherCv : [])].slice(0, 3).join(" · ")}{n > 3 ? ` +${n - 3}` : ""}</span></span>
                      <span className="bf-fam-n">{n + (g.name === "Languages" ? spokenExtra.length : 0)}</span>
                      <Icon name="chevron" size={16} className="bf-fam-chev" />
                    </summary>
                    {chips}
                  </details>
                ) : <div className="bf-group" key={g.name}><h4>{g.name}</h4>{chips}</div>;
              })() : null)}
            </div>
            {removed.size > 0 && <Button size="sm" variant="ghost" onClick={() => setRemoved(new Set())} style={{ marginTop: 8 }}>Undo removals ({removed.size})</Button>}
            <div className="field add-skill" style={{ marginTop: 16 }}>
              <label htmlFor="add-skill">Add a skill</label>
              <MultiCombo id="add-skill" label="Add a skill" values={[]} onChange={add} allowCustom options={known.filter((k) => !have.has(k.toLowerCase()))}
                placeholder="e.g. Power BI" invalid={!!addErr} />
              {adding ? <Working label={`Adding ${adding}…`} /> : <span className="hint">Counts as listed until proven.</span>}
              {addErr && <p className="err field-err" role="alert"><Icon name="alert" size={14} />{addErr}</p>}
            </div>
          </div>
        </div>

        <hr className="divider" />
        <div>
          <div className="bf-h"><h3>Looking for</h3></div>
          <dl className="bf-look">
            <dt>Roles</dt><dd>{(p.roles ?? []).join(", ") || "JIA will pick"}</dd>
            <dt>Type</dt><dd>{JOB_TYPES[p.job_type ?? "internship"]}, from {monthName(p.start_date)}</dd>
            <dt>Where</dt><dd>{p.anywhere ? "Anywhere" : `${p.location?.label ?? ""}, within ${p.radius_km ?? 50} km`}{p.remote_ok ? " · remote OK" : ""}</dd>
            <dt>Countries</dt><dd>{(p.countries ?? []).join(", ")}{p.work_rights?.length ? ` · can work in ${p.work_rights.join(", ")}` : ""}</dd>
            {!!p.salary_min && <><dt>Salary floor</dt><dd className="num">{p.salary_min.toLocaleString()} a month</dd></>}
          </dl>
        </div>
      </section>

      <section className="card pad-lg bf-more" aria-labelledby="more-l">
        <label htmlFor="more" id="more-l" className="h4" style={{ fontSize: "var(--t-17)" }}>Anything else JIA should know?<Opt /></label>
        <textarea id="more" className={`textarea${moreErr ? " invalid" : ""}`} rows={3} maxLength={2000} value={more}
          onChange={(e) => { setMore(e.target.value); setMoreErr(""); }} aria-invalid={!!moreErr || undefined} aria-describedby="more-h"
          placeholder={"Clubs, languages, side projects, a hackathon…\nOne per line, e.g. Hackathon (2 days): built a Power BI dashboard"} />
        <div className="row">
          <span className="hint" id="more-h">JIA only adds skills it finds.</span>
          <Button onClick={sendMore} disabled={sending || !more.trim()}>{sending ? <Working label="Reading it…" /> : <><Icon name="plus" />Add to my profile</>}</Button>
        </div>
        {moreErr && <p className="err field-err" role="alert"><Icon name="alert" size={14} />{moreErr}</p>}
        {moreOk && <p className="bf-ok" role="status"><Icon name="check" size={15} />{moreOk}</p>}
      </section>

      {briefSteps.length > 0 && (
        <details className="sec">
          <summary>How JIA read this <span className="small" style={{ marginLeft: "auto", marginRight: 12, fontWeight: 400 }}>{briefSteps.length} steps, skills found in code</span></summary>
          <div className="stack"><StepList steps={briefSteps} /></div>
        </details>
      )}

      <div className="row">
        <Button variant="go" size="lg" onClick={search} disabled={pending || kept.length === 0}>
          {searching ? <Working label="Starting the search…" /> : <><Icon name="check" />Looks right, search</>}
        </Button>
        <Button size="lg" onClick={onEdit} disabled={searching}>Edit brief</Button>
        {kept.length === 0 && <span className="err" role="alert">Keep at least one skill to search.</span>}
      </div>
    </div>
  );
}
