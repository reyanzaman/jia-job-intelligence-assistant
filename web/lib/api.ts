// Typed client for the JIA v2 API (docs/specs/api-v2.md). Every call carries X-Passcode;
// a 401 opens the passcode sheet and retries once the user enters it.
import type { Application, Arena, CheckpointResult, Choice, CvRating, ModuleResult, JiaState, Prefs, QuizQuestion, RenderResult, Resume, SamplePersona, Stage } from "./types";

const PASS_KEY = "jia-pass";
const SID_KEY = "jia-sid";

export class NotReadyError extends Error {
  constructor(public route: string) { super(`${route} is coming online`); }
}
export class SessionExpiredError extends Error {}
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export const passcode = {
  get: () => (typeof window === "undefined" ? "" : sessionStorage.getItem(PASS_KEY) ?? ""),
  set: (v: string) => sessionStorage.setItem(PASS_KEY, v),
};
export const sid = {
  get: () => (typeof window === "undefined" ? "" : sessionStorage.getItem(SID_KEY) ?? ""),
  set: (v: string) => sessionStorage.setItem(SID_KEY, v),
  clear: () => sessionStorage.removeItem(SID_KEY),
};
/** This browser's own saved sessions, most recent first (localStorage, so they outlive the tab). Only these are ever listed. */
const LIST_KEY = "jia-sessions";
export const savedSessions = {
  list: (): string[] => {
    try { const v = JSON.parse(localStorage.getItem(LIST_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
    catch { return []; }
  },
  set: (ids: string[]) => { try { localStorage.setItem(LIST_KEY, JSON.stringify(ids.slice(0, 30))); } catch { /* private mode */ } },
  add: (id: string) => savedSessions.set([id, ...savedSessions.list().filter((x) => x !== id)]),
  remove: (id: string) => savedSessions.set(savedSessions.list().filter((x) => x !== id)),
};
export type SessionSummary = { id: string; name: string; role: string; stage: Stage; jobs: number; updated: number };

/** Start over: forget everything this tab stored (session id, CV draft, anything else) except the passcode. */
export function clearTabStorage() {
  const keep = passcode.get();
  try { sessionStorage.clear(); if (keep) passcode.set(keep); } catch { /* storage blocked: nothing was stored */ }
}

// The passcode sheet registers itself here; api() awaits it on 401.
type Asker = (wrong: boolean) => Promise<string>;
let asker: Asker | null = null;
export function onPasscodeNeeded(fn: Asker | null) { asker = fn; }

type Body = { json?: unknown; form?: FormData; method?: "GET" | "POST" };

// Connection health, for the banner: offline (the device says so), slow (a quick request is taking long), or ok.
export type Net = "ok" | "slow" | "offline";
const netFns = new Set<(n: Net) => void>();
let slowNow = 0;
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const tell = () => { const n: Net = offline() ? "offline" : slowNow > 0 ? "slow" : "ok"; netFns.forEach((f) => f(n)); };
export const net = {
  now: (): Net => (offline() ? "offline" : slowNow > 0 ? "slow" : "ok"),
  on: (f: (n: Net) => void) => { netFns.add(f); return () => { netFns.delete(f); }; },
};
if (typeof window !== "undefined") { window.addEventListener("online", tell); window.addEventListener("offline", tell); }
export const OFFLINE_MSG = "You're offline. Check your internet connection; JIA carries on when you're back.";
const UNREACHABLE_MSG = "Can't reach JIA right now (the connection dropped or is very slow). Check your internet, then retry.";
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** fetch with the network handled: no attempt while offline, a "slow" flag after 8 s on quick (GET) calls,
 *  GETs time out at 30 s and retry 3 times with back-off; uploads and AI work (POST) are never cut off or re-sent. */
async function send(path: string, init: RequestInit): Promise<Response> {
  const get = (init.method ?? "GET") === "GET";
  for (let i = 0; ; i++) {
    if (offline()) { tell(); throw new ApiError(OFFLINE_MSG, 0); }
    const ctl = new AbortController();
    let slow = false;
    const t1 = get ? setTimeout(() => { slow = true; slowNow++; tell(); }, 8000) : undefined;
    const t2 = get ? setTimeout(() => ctl.abort(), 30000) : undefined;
    try {
      return await fetch(path, { ...init, signal: ctl.signal });
    } catch {
      if (!get || i >= 3) throw new ApiError(offline() ? OFFLINE_MSG : UNREACHABLE_MSG, 0);
      await pause(1000 * 2 ** i);
    } finally {
      clearTimeout(t1); clearTimeout(t2);
      if (slow) { slowNow--; tell(); }
    }
  }
}

async function raw(path: string, b: Body = {}, tries = 0): Promise<Response> {
  const headers: Record<string, string> = { "X-Passcode": passcode.get() };
  let body: BodyInit | undefined;
  if (b.form) body = b.form;
  else if (b.json !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(b.json); }
  const r = await send(path, { method: b.method ?? (body ? "POST" : "GET"), headers, body });
  if (r.status === 401 && asker && tries < 5) {
    passcode.set(await asker(tries > 0 || !!passcode.get()));
    return raw(path, b, tries + 1);
  }
  if (!r.ok) {
    const e = await r.json().catch(() => ({ detail: r.statusText }));
    const detail = typeof e.detail === "string" ? e.detail : Array.isArray(e.detail) ? "Please check the form" : r.statusText;
    if (r.status === 404 && /session expired/i.test(detail)) throw new SessionExpiredError(detail);
    if (r.status === 404 || r.status === 405) throw new NotReadyError(path.split("?")[0]);
    throw new ApiError(detail || `Error ${r.status}`, r.status);
  }
  return r;
}

async function j<T>(path: string, b: Body = {}): Promise<T> {
  return (await raw(path, b)).json() as Promise<T>;
}

const id = () => sid.get();
const q = (path: string) => `${path}?id=${encodeURIComponent(id())}`;

export type ApiKey = { name: string; label: string; set: boolean; ends: string; source: "none" | "interface" | ".env" };

export const api = {
  keys: () => j<{ keys: ApiKey[] }>(q("/api/v2/settings/keys")),
  setKeys: (keys: Record<string, string>) => j<{ keys: ApiKey[] }>("/api/v2/settings/keys", { json: { id: id(), keys } }),
  newSession: async () => {
    const r = await j<{ id: string }>("/api/session", { method: "POST" });
    sid.set(r.id);
    savedSessions.add(r.id);
    return r.id;
  },
  sessions: (ids: string[]) => j<{ sessions: SessionSummary[] }>(`/api/v2/sessions?ids=${encodeURIComponent(ids.join(","))}`),
  deleteSession: (sessionId: string) => j<{ ok: boolean }>("/api/v2/sessions/delete", { json: { id: sessionId } }),
  info: () => j<{ provider: string; model: string; voice: string; voice_ready: boolean; default_voice: string }>("/api/info"),
  state: () => j<JiaState>(q("/api/v2/state")),
  stage: (stage: Stage) => j<JiaState>("/api/v2/stage", { json: { id: id(), stage } }),

  brief: (prefs: Partial<Prefs> & Record<string, unknown>, files: { cv?: File | null; linkedin?: File | null; extra?: File | null },
    github: string, portfolio: string, skills = "", experience = "") => {
    const f = new FormData();
    f.set("id", id());
    f.set("prefs", JSON.stringify(prefs));
    f.set("github", github);
    f.set("portfolio", portfolio);
    f.set("skills", skills);
    f.set("experience", experience);
    if (files.cv) f.set("cv", files.cv);
    if (files.linkedin) f.set("linkedin", files.linkedin);
    if (files.extra) f.set("extra", files.extra);
    return j<JiaState>("/api/v2/brief", { form: f });
  },
  /** What the brief form can fill from a CV as soon as it is added (nothing is saved until the brief is sent). */
  prefill: (cv: File) => {
    const f = new FormData();
    f.set("id", id());
    f.set("cv", cv);
    return j<{ skills: string; experience: string; github: string; portfolio: string; city: string; months: number | null; name: string }>(
      "/api/v2/brief/prefill", { form: f });
  },
  search: (remove: string[]) => j<JiaState>("/api/v2/search", { json: { id: id(), remove } }),
  knownSkills: async () => (await j<{ skills: string[] }>(q("/api/v2/skills"))).skills,
  addSkill: (skill: string) => j<JiaState>("/api/v2/skills", { json: { id: id(), skill } }),
  select: (job_ids: string[]) => j<JiaState>("/api/v2/select", { json: { id: id(), job_ids } }),
  plan: (choices: Record<string, Choice>) => j<JiaState>("/api/v2/plan", { json: { id: id(), choices } }),
  nextBatch: () => j<JiaState>("/api/v2/next-batch", { json: { id: id() } }),

  course: async (job_id: string) => {
    try { return await j<JiaState>("/api/v2/course", { json: { id: id(), job_id } }); }
    catch (e) { if (e instanceof ApiError && e.status === 409) throw new ApiError("Your course is already building.", 409); throw e; }
  },
  /** The counsellor's feedback on the student's side and argument in the course's closing debate. */
  courseDebate: (side: "arif" | "lin" | "both", text: string) =>
    j<{ feedback: string; ai: boolean }>("/api/v2/course/debate", { json: { id: id(), side, text } }),
  quiz: (skill: string) => j<JiaState & { questions: QuizQuestion[] }>("/api/v2/quiz", { json: { id: id(), skill } }),
  checkpoint: (skill: string, answers: { q: string; a: string }[]) =>
    j<JiaState & { result: CheckpointResult }>("/api/v2/checkpoint", { json: { id: id(), skill, answers } }),
  projects: () => j<JiaState>(q("/api/v2/projects")),
  projectBrief: (project_id: string) => j<JiaState>("/api/v2/projects/brief", { json: { id: id(), project_id } }),
  courseCast: () => j<JiaState>("/api/v2/course/cast", { json: { id: id() } }),
  /** Grade a module's checkpoint (answers are option indexes); 70+ proves the skill, like any checkpoint. */
  moduleCheckpoint: (module: number, answers: { q: string; a: number }[]) =>
    j<JiaState & { result: ModuleResult; module: number; skill: string }>("/api/v2/course/checkpoint", { json: { id: id(), module, answers } }),

  /** A starter repo on the student's GitHub: README plan and stub files only, never solution code. */
  starter: (project_id: string, token: string, repo: string, isPrivate: boolean) =>
    j<JiaState>("/api/v2/projects/starter", { json: { id: id(), project_id, token, repo, private: isPrivate } }),
  /** The same starter as a zip, for students without a GitHub token. */
  starterZip: async (project_id: string) => (await raw("/api/v2/projects/starter", { json: { id: id(), project_id } })).blob(),
  /** The project handbook as an A4 PDF (rendered in code; needs X-Passcode, so fetched as a blob). */
  projectPdf: async (project_id: string) => (await raw(`${q("/api/v2/projects/pdf")}&project_id=${encodeURIComponent(project_id)}`)).blob(),
  projectDone: (project_id: string, repo_url: string) =>
    j<JiaState>("/api/v2/projects/done", { json: { id: id(), project_id, repo_url } }),

  resume: async () => (await j<{ resume: Resume }>(q("/api/v2/resume"))).resume,  // the route returns the whole state
  saveResume: (resume: Resume) => j<unknown>("/api/v2/resume", { json: { id: id(), resume } }),
  tailor: (job_id: string) => j<unknown>("/api/v2/resume/tailor", { json: { id: id(), job_id } }),
  render: () => j<RenderResult>("/api/v2/resume/render", { json: { id: id() } }),
  /** The preview needs X-Passcode, so it's fetched and shown via srcdoc rather than an iframe src. */
  previewHtml: async () => (await raw(q("/api/v2/resume/preview"))).text(),
  jsonResume: async () => (await raw(q("/api/v2/resume/json"))).blob(),
  /** Page one of the student's CV in a design, as an object URL (needs X-Passcode, so fetched, not linked). */
  /** Optional CV photo (JPG/PNG); the server validates, crops and re-encodes it. */
  resumePhoto: (photo: File) => { const f = new FormData(); f.set("id", id()); f.set("photo", photo); return j<JiaState>("/api/v2/resume/photo", { form: f }); },
  resumePhotoRemove: () => j<JiaState>("/api/v2/resume/photo/remove", { json: { id: id() } }),
  resumeThumb: async (template: string) => URL.createObjectURL(await (await raw(`${q("/api/v2/resume/thumb")}&template=${encodeURIComponent(template)}`)).blob()),

  applyPrepare: (job_ids: string[]) => j<JiaState>("/api/v2/apply/prepare", { json: { id: id(), job_ids } }),
  applyFill: (job_id: string) => j<JiaState>("/api/v2/apply/fill", { json: { id: id(), job_id } }),
  applySubmit: (job_id: string) => j<JiaState>("/api/v2/apply/submit", { json: { id: id(), job_id } }),
  applyStatus: (job_id: string, status: Application["status"]) => j<JiaState>("/api/v2/apply/status", { json: { id: id(), job_id, status } }),
  applyZip: (everything = false) => j<{ file: string }>("/api/v2/apply/zip", { json: { id: id(), everything } }),
  /** Draft (never send) the application email for a job that takes applications by email: one AI call. */
  applyEmail: (job_id: string) => j<JiaState>("/api/v2/apply/email", { json: { id: id(), job_id } }),

  arenaStart: (job_id: string) => j<JiaState>("/api/v2/arena/start", { json: { id: id(), job_id } }),
  arenaAnswer: (answer: string, seconds: number | null, spoken: boolean, probed = false, silences = 0, skipped = false) =>
    j<JiaState & { probe?: string; finished?: boolean }>("/api/v2/arena/answer", { json: { id: id(), answer, seconds: seconds ?? undefined, spoken, probed, silences, skipped } }),
  arenaJudge: () => j<JiaState>("/api/v2/arena/judge", { json: { id: id() } }),
  arenaGet: () => j<{ arena: Arena | null }>(q("/api/v2/arena")),
  arenaAsk: (key: string, question: string) => j<JiaState>("/api/v2/arena/ask", { json: { id: id(), key, question } }),
  arenaReply: (answer: string) => j<JiaState>("/api/v2/arena/reply", { json: { id: id(), answer } }),

  tts: async (text: string, voice = "", style = ""): Promise<Blob | null> => {
    const r = await raw("/api/tts", { json: { id: id(), text, voice, style } });
    return r.status === 204 ? null : r.blob();
  },
  /** A random fictional sample student for the country, with a matching name and their two-column CV. */
  sample: async (country: string) => {
    const r = await raw(`${q("/api/v2/sample")}&country=${encodeURIComponent(country)}`);
    const who = JSON.parse(r.headers.get("X-Sample") || "{}") as SamplePersona;
    const slug = (who.name || "sample").toLowerCase().replace(/[^a-z]+/g, "_");
    return { who, cv: new File([await r.blob()], `${slug}_demo_cv.pdf`, { type: "application/pdf" }) };
  },
  rating: async () => (await j<{ rating: CvRating }>(q("/api/v2/resume/rating"))).rating,
};

export const fileUrl = (name: string) => `/files/${encodeURIComponent(id())}/${encodeURIComponent(name)}`;

/** Normalise "is this action's state" — some actions return state, others an envelope. */
export function asState(x: unknown): JiaState | null {
  if (x && typeof x === "object") {
    const o = x as Record<string, unknown>;
    if (typeof o.stage === "string" && Array.isArray(o.jobs)) return o as unknown as JiaState;
    if (o.state) return asState(o.state);
  }
  return null;
}

/** ATS X-ray: the original upload vs JIA's CV, both parsed the way a hiring system does (computed in code, cached). */
export const getXray = (job_id = "") => j<import("./types").AtsXray>(`${q("/api/v2/resume/xray")}&job_id=${encodeURIComponent(job_id)}`);

/** "What JIA did": the session's activity log. */
export const getTrace = () => j<import("./types").Trace>(q("/api/v2/trace"));

/** The skill check's profile summary: what JIA read from the brief (no AI call). */
export const getBriefSummary = () => j<import("./types").BriefSummary>(q("/api/v2/brief/summary"));
/** "Anything else JIA should know?": parsed like the typed experience, then the state comes back. */
export const briefMore = (text: string) => j<JiaState>("/api/v2/brief/more", { json: { id: sid.get(), text } });
/** The loaded sample student's CV page as an object URL (the image needs X-Passcode, so it's fetched, not linked). */
export const sampleCvPage = async (page = 0) => URL.createObjectURL(await (await raw(`${q("/api/v2/sample/preview")}&page=${page}`)).blob());

/** Skill check: one AI call writes the questions; the server keeps the keys and grades every answer in code. */
type VerifyOut = { verified: Record<string, import("./types").Verified> };
export const verify = {
  get: () => j<VerifyOut & { questions: import("./types").VerifyQuestion[] }>(q("/api/v2/verify")),
  start: (skills?: string[]) => j<VerifyOut & { questions: import("./types").VerifyQuestion[] }>("/api/v2/verify/start", { json: { id: sid.get(), skills } }),
  /** Answers line up with the questions: an option index (MCQ) or text (scenario). */
  submit: (answers: (number | string | null)[]) => j<VerifyOut & { result: Record<string, import("./types").Verified> }>("/api/v2/verify/submit", { json: { id: sid.get(), answers } }),
};
/** What a course for this job would teach (modules, level), computed in code before any AI runs. */
export const coursePreview = (job_id: string) =>
  j<import("./types").CoursePreview>(`${q("/api/v2/course/preview")}&job_id=${encodeURIComponent(job_id)}`);
