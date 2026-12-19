// Types for GET /api/v2/state and the v2 actions (docs/specs/api-v2.md).

export type Stage = "brief" | "search" | "jobs" | "analysis" | "decide" | "prepare" | "projects" | "cv" | "interview" | "apply";
export type StepState = "running" | "done" | "error" | "blocked";
export type Band = "Strong apply" | "Apply" | "Maybe" | "Skip";
export type JobType = "internship" | "full-time" | "part-time" | "any";

export interface Step { tool: string; label: string; state: StepState; summary: string; error?: string | null }

export interface Place { label: string; lat?: number | null; lon?: number | null; country?: string }

export interface Skill { key: string; skill: string; evidence: string }

export interface Profile {
  name: string; email: string; phone: string; headline?: string;
  links: { linkedin?: string; github?: string; portfolio?: string };
  location: Place | null; radius_km: number | null; remote_ok: boolean | null; anywhere: boolean | null;
  countries: string[] | null; work_rights: string[] | null; roles: string[] | null;
  job_type: JobType | null; salary_min: number | null; start_date: string | null;
  months_experience: number | null; has_degree: boolean | null;
  skills: Skill[];
}

export interface JobCard {
  id: string; title: string; company: string; logo: string; location: string; country: string;
  lat?: number | null; lon?: number | null; distance_km: number | null; remote: boolean; url: string; reposted?: boolean; listed_on?: string;
  source: string; posted: string; salary: string; fit: number; have: string[]; missing: string[];
  scam_flags: string[]; chance: number; band: Band; grade: number; stops: string[];
  apply_kind: "form" | "email" | "external";
  /** Skill fit 0-100 (chance.skill_fit) and the reasons behind it and behind `chance`, all computed in code. */
  skill_fit?: number; fit_why?: Why[]; chance_why?: Why[];
}
export interface Why { text: string; good: boolean }

export interface Factor { key: string; label: string; score: number; weight: number; points: number }
export interface Chance { fit: number; grade: number; band: Band; chance: number; range: [number, number]; stops: string[]; factors: Factor[] }
export interface Decision {
  now: Chance; prepared: Chance; gain: number;
  drivers: { label: string; gain: number }[];
  gaps: { skill: string; importance: "critical" | "high" | "preferred" }[];
  prep_days: number;
  /** Strict flag from chance.py: far more experience than asked and core skills proven. */
  overqualified?: boolean;
  /** Always at least one concrete improvement (computed in code). */
  next_step?: string;
  /** JIA's recommendation, computed in code: "prepare" when preparing adds 5+ points. */
  verdict?: Choice;
}
export interface Analysis {
  /** you / need are 0..1: you = evidence strength, need = importance across the selected jobs. */
  radar: { skill: string; key?: string; you: number; need: number; tier?: number; basis?: string; /** how many picked jobs ask for it */ asked?: number }[];
  summary: { jobs: number; avg_now: number; avg_prepared: number; gaps: number; prep_days: number };
  experience: { months: number; needed_months?: number; entries?: number };
  strengths: string[];
  gap_skills?: string[];
  decisions: Record<string, Decision>;
}

export type Choice = "apply" | "prepare";

/** A generated person (Track 1: classroom cast, interviewers). */
export interface Person { name: string; gender?: "m" | "f"; face?: string; voice?: string; voice_style?: string }
export interface CoursePreview {
  job_title: string; company: string; level: string; has_gaps: boolean;
  modules: { key: string; skill: string; gap: boolean; level: string }[];
}
export interface Course {
  people?: Partial<Record<"maya" | "arif" | "lin" | "sam", Person>>; // the course's people by seat id
  job_id?: string; status: "idle" | "queued" | "running" | "succeeded" | "failed"; progress: number;
  message?: string; url?: string; embed_url?: string; scenes?: number; checkpoints: Record<string, number>;
  source?: string; slides?: Slide[];
  /** JIA's own course: one module per skill, each ending in a code-graded checkpoint. */
  modules?: CourseModule[];
  /** slides while the modules are written → ready. */
  phase?: "connect" | "outline" | "scenes" | "slides" | "ready" | ""; total?: number;
  notice?: string; cast?: Partial<Record<"maya" | "arif" | "lin" | "sam", string>>;
  /** The closing roundtable: two classmates argue opposite sides, then the student picks one and may argue it. */
  debate?: CourseDebate | null;
  /** The course's level, computed in code from the gap analysis (and a skill check when there is one). */
  level?: CourseLevel; job_title?: string; company?: string;
  /** Every module planned, in order; modules stream in while the course is running (append-only, by index). */
  outline?: { key: string; skill: string }[];
}
export type CourseLevel = "beginner" | "intermediate" | "advanced";

export interface Slide { skill: string; title: string; bullets: string[]; narration: string }

/** One slide of JIA's own course. Which fields are set depends on `kind`. */
export interface CourseSlide {
  kind: "intro" | "points" | "flow" | "compare" | "code" | "tip" | "board" | "solve"; title: string; notes: string;
  /** board: a labelled whiteboard drawing (things in order, or the parts of one thing); solve: a worked example. */
  layout?: "flow" | "parts"; items?: BoardItem[]; center?: { shape: string; label: string }; hi?: number;
  problem?: string; answer?: string;
  lead?: string; points?: (string | { h: string; d: string })[]; steps?: { h: string; d?: string; note?: string; show?: StepShow }[];
  left?: { label: string; items: string[] }; right?: { label: string; items: string[] };
  lang?: string; code?: string; focus?: number[]; caption?: string; quote?: string;
}
export interface BoardItem { shape: string; label: string; note: string }
export type StepShow = { type: "bars"; items: { label: string; value: number }[]; unit: string; hi: number | null }
  | { type: "calc"; top: string; bottom: string; result: string } | { type: "chips"; items: string[] };
export interface CourseModule {
  key: string; skill: string; title: string; goal: string; icon: string;
  slides: CourseSlide[]; quiz: { q: string; options: string[] }[];
  /** For the module report: what the student can now do, where the job uses it, interview questions it prepares. */
  level?: CourseLevel; takeaways?: string[]; use_it?: string; asks?: string[]; cards?: { front: string; back: string }[];
  /** Interactive moments: a classmate's question after slide `after` (at most 2), and a practice lab before the checkpoint. */
  chat?: ClassChat[]; lab?: PracticeLab | null;
}
export type Classmate = "arif" | "lin";
export interface ClassChat { after: number; asker: Classmate; q: string; a: string }
/** A short work simulation; answer is the right option's index (practice only, marked in the page). */
export interface PracticeLab {
  title: string; scenario: string; table?: { cols: string[]; rows: string[][] }; code?: { lang: string; code: string };
  steps: { q: string; options: string[]; answer: number; feedback: string[] }[];
}
export interface CourseDebate { q: string; arif: { side: string; turns: string[] }; lin: { side: string; turns: string[] } }
export interface ModuleResult { score: number; feedback: { q: string; correct: boolean; note: string; why?: string }[] }

export interface Project {
  id: string; title: string; skills: string[]; gap_skills?: string[]; brief: string;
  steps: { title: string; detail: string }[];
  status: "todo" | "building" | "done" | "published";
  repo_url: string; pages_url: string; cv_line: string; for_jobs?: string[]; note?: string;
  kind?: "gap" | "showcase"; error?: string;
  data?: { name: string; url: string }; accept?: string[]; ideas?: string[];
  handbook?: Handbook; writing?: boolean; // writing: the server is writing the handbook right now
  draft?: Handbook; // part 1 of the handbook while part 2 is still being written (no milestones yet)
  report?: RepoReport | null; // set by "check my repo": graded in code (prep.grade_repo) from what GitHub shows
}
export interface RepoReport {
  score: number; grade: "A" | "B" | "C" | "D" | "F";
  criteria: { key: string; label: string; score: number; note: string }[]; next: string[];
}
// Project handbook: words from one cached LLM call; sources, visual kind and repo tree come from code
export type VisualKind = "dashboard" | "flow" | "chat" | "app" | "mobile" | "report" | "camera";
export interface Handbook {
  overview: string; goal: string; build: string[];
  visual: { kind: VisualKind; title: string; parts: string[] };
  stack: { name: string; why: string }[];
  sources: { name: string; url: string; what: string }[]; data_tip: string;
  milestones: { title: string; tasks: string[]; done_when: string; hours: number }[]; hours: number;
  repo: { path: string; what: string }[];
  stretch: string[]; cv_tips: string[]; interview: { q: string; hint: string }[]; yours: { h: string; d: string }[];
}

export interface ResumeItemWork { name: string; position: string; startDate: string; endDate: string; highlights: string[] }
export interface ResumeItemEdu { institution: string; studyType: string; area: string; startDate: string; endDate: string; score: string }
export interface ResumeItemProject { name: string; description: string; url: string; highlights: string[]; keywords: string[] }
export interface ResumeItemSkill { name: string; keywords: string[] }
export interface ResumeItemLang { language: string; fluency: string }
export interface ResumeItemCert { name: string; issuer?: string; date?: string; url?: string }
/** classic..elegant are ATS-safe; studio, bold and editorial are "designed" (resume.py DESIGNED). */
export type Template = "classic" | "modern" | "compact" | "elegant" | "studio" | "bold" | "editorial";
export interface Resume {
  basics: {
    name: string; label: string; email: string; phone: string; url: string; summary: string;
    location: { city: string; countryCode: string };
    profiles: { network: string; url: string }[];
  };
  work: ResumeItemWork[]; education: ResumeItemEdu[]; projects: ResumeItemProject[];
  skills: ResumeItemSkill[]; certificates: ResumeItemCert[]; languages: ResumeItemLang[];
  meta: { template: Template; accent: string; font: string; size: number; spacing: number; sections: string[]; job_id: string; ats?: number;
    /** Optional photo, "<session>/<file>", set only by POST /api/v2/resume/photo. */
    photo?: string };
}

export type AppStatus = "draft" | "filling" | "awaiting_approval" | "submitted" | "failed" | "manual" | "interview" | "offer" | "rejected";
export interface Application {
  job: JobCard; status: AppStatus; cover_letter: string;
  /** to: set when the listing takes applications by email (apply.py email_apply). The rest is filled by
   *  POST /api/v2/apply/email only when the student asks ("drafted"). JIA never sends it. */
  email: { to: string; subject: string; body: string; mailto: string; drafted?: boolean; attachments?: { label: string; file: string }[] };
  answers: { field: string; value: string }[];
  files: { pdf?: string; docx?: string; letter_pdf?: string };
  screens: string[]; log: string[]; error: string;
  phase?: "launch" | "open" | "find" | "fill" | "approval" | "";
  /** Why auto-fill stepped aside (apply.py STOP_MSG); "" while it works or once it reached the approval step. */
  stop?: "bot" | "login" | "no_form" | "captcha" | "no_submit" | "slow" | "error" | "setup" | "";
  /** The best place to apply: the employer's own site or ATS before job boards. */
  apply_url?: string;
  /** Each link auto-fill tried, in order. */
  tried?: { host: string; result: string }[];
}

export interface JiaState {
  stage: Stage; busy: boolean; steps: Step[]; profile: Profile; jobs: JobCard[]; selected: string[];
  analysis: Analysis | null; plan: Record<string, Choice>; course: Course; projects: Project[];
  resume: Resume | null; applications: Record<string, Application>;
  interview: Record<string, { readiness: number; turns: number; mode?: string; rank?: number; q?: number; interviewer?: Person & { started?: boolean } }>;
  spend_usd: number; model: string; fresh?: { at?: number; count?: number }; arena?: Arena | null;
  /** Picked jobs waiting for the next analysis batch, and the batch progress. */
  queue?: string[]; batch?: Batch;
  /** Counted in code from the listings in scope (unlockd/engine.market). */
  market?: Market | null;
  /** CV problems found in code (resume.check); errors block export. null until the CV exists. */
  cv_check?: CvCheck | null;
}

/** Analysis runs `size` jobs at a time: batch n of `of`; `left` picked jobs still queued; `unplanned` analysed jobs with no plan yet. */
export interface Batch { n: number; of: number; size: number; left: number; unplanned: number }

export interface Prefs {
  location: Place | null; anywhere: boolean; radius_km: number; remote_ok: boolean;
  countries: string[]; work_rights: string[]; needs_sponsorship?: boolean; roles: string[];
  job_type: JobType; salary_min: number; start_date: string; months_experience: number | ""; has_degree: boolean;
  links: { linkedin?: string; github?: string; portfolio?: string };
}

export interface QuizQuestion { q: string; kind: "mcq" | "short"; options?: string[] }
export interface CheckpointResult { score: number; feedback: { q: string; correct: boolean; note: string; score?: number }[] }
/** Skill check (unlockd/verify.py): questions without their keys; results graded in code. */
export interface VerifyQuestion { skill: string; name: string; q: string; kind: "mcq" | "short"; difficulty: "easy" | "medium" | "hard"; options?: string[] }
export interface Verified { level: "beginner" | "intermediate" | "advanced"; score: number; claimed: string; verdict: "verified" | "partly verified" | "not verified" }
export interface CvIssue { level: "error" | "warning"; section: string; id: string; msg: string }
export interface CvCheck { errors: number; warnings: number; issues: CvIssue[] }
export interface RenderResult { pdf: string; docx: string; ats?: number | { score?: number }; xray?: { issues: string[] } }

// Competitive interview (unlockd/arena.py)
export interface ArenaCandidate { face?: string; voice_style?: string; key: string; name: string; you?: boolean; background?: string; months?: number; skills?: string[]; style?: string; voice?: string; gender?: "m" | "f"; persona?: { vibe: string; traits: string };
  /** Real university in the rival's background; playback speed of their voice (pitch kept). */
  uni?: string; rate?: number;
  /** Read-only CV shown from the seat: the student's own, or a short one made in code for a fictional rival. */
  cv?: ArenaCv }
export interface ArenaCv { headline?: string; fictional?: boolean; skills?: string[];
  education?: { school: string; degree: string; dates?: string }[];
  experience?: { title: string; org: string; dates?: string; bullets?: string[] }[];
  projects?: { name: string; tech?: string[] }[] }
export interface ArenaQuestion { kind: "behavioural" | "technical" | "situational" | "why"; text: string;
  /** Said to the student only, before the question: names an item on their CV. */
  lead?: string }
export interface ArenaDelivery { spoken: boolean; words: number; fillers: number; wpm: number; pace: string;
  hedges?: number; star?: string[]; specifics?: number; silences?: number; seconds?: number; gave_up?: boolean; score?: number }
/** A rival's performance on one question, drawn in code before the words were written. */
export interface ArenaPerf { quality: "strong" | "adequate" | "weak" | "blank"; nerves: number; words: number; fillers: number; false_starts: number; event: "none" | "stall" | "repeat" | "blank" | "give_up"; wpm: number }
export interface ArenaPart { key: "content" | "delivery" | "composure"; label: string; weight: number; score: number }
export interface ArenaSignals { answers: number; words: number; seconds: number; fillers: number; per_min: number; hedges: number; star: number; specific: number; results: number; silences: number; wpm: number | null; score: number }
export interface ArenaExchange { q: string; a: string }
export interface ArenaRound {
  q: ArenaQuestion; answers: Record<string, string>; delivery?: ArenaDelivery;
  probes?: Record<string, ArenaExchange>; asks?: (ArenaExchange & { to: string })[];
  challenge?: { from: string; q: string; a: string | null; status: "running" | "ready" | "error"; declined?: boolean };
  /** A rival questioning another rival this round (code-decided, at most one a round). */
  peer?: { from: string; to: string; q: string; a: string };
  /** Everyone's measured delivery this round; the rivals' draws, voice instructions and "could you repeat that?" moments. */
  signals?: Record<string, ArenaDelivery>; perf?: Record<string, ArenaPerf>; voice?: Record<string, string>;
  repeats?: Record<string, { ask: string; again: string }>;
  /** The interviewer's spoken reaction to the student's answer, its verdict and their mood after it (decided per answer). */
  react?: string; verdict?: string; mood?: ArenaMood["level"]; skipped?: boolean;
}
export interface ArenaBoardRow { key: string; name: string; you: boolean; total: number; criteria: { key: string; label: string; score: number }[]; strength: string; weakness: string; notes?: string[]; tips?: string[];
  /** Points added in code for questions between candidates (declined: negative; answered well: positive). */
  adjust?: { points: number; reason: string }[];
  /** Content / Delivery / Composure (0-10, weighted into the total) and the delivery numbers behind them. */
  parts?: ArenaPart[]; signals?: ArenaSignals; events?: string[] }
export interface ArenaResult { winner: string; you_won: boolean; rank: number; market_note: string; board: ArenaBoardRow[]; why: { vs: string; you: boolean; margin: number; edges: string[] }[];
  weights?: { key: string; label: string; weight: number }[]; feedback?: string[] }
/** The interviewer's patience (0-100, kept in code) and the mood it maps to. */
export interface ArenaMood { patience: number; level: "calm" | "impatient" | "irritated" | "fed_up"; label: string }
export interface Arena {
  job_id: string; title: string; company: string; where: string; year: string;
  interviewer: { name: string; title: string; style: string; voice: string; gender?: "m" | "f"; face?: string; voice_style?: string; mood_style?: string };
  candidates: ArenaCandidate[]; questions: ArenaQuestion[]; turn: number;
  status: "answering" | "judging" | "done"; rounds: ArenaRound[]; result: ArenaResult | null;
  est_minutes?: number; asks_left?: number; probes_left?: number; mood?: ArenaMood;
  /** The interviewer's welcome (who they are, the role from the listing, the process), said before the first question. */
  intro?: string;
  /** The interviewer cut in on the student's answer: the follow-up and the first answer, waiting for the reply. */
  pending_probe?: string; pending_answer?: { text: string };
}

// "Try with a sample student" (GET /api/v2/sample): a random fictional persona matching the country
export interface SamplePersona { name: string; country: string; city: string; salary: number; experience: string }

// CV rating against cited benchmarks (GET /api/v2/resume/rating), computed in code
export interface RatingSource { name: string; url: string; kind: "industry data" | "survey" | "official" }
export interface RatingMeasure {
  key: string; label: string; value: string; verdict: "ahead" | "typical" | "behind" | "met" | "below" | "info"; peer: boolean;
  note: string; fix: string; you: number | null; mark: number | null; mark_label: string; band: [number, number] | null; source: RatingSource;
}
export interface CvRating {
  overall: { label: "Ahead of most" | "Typical" | "Behind most"; ahead: number; behind: number; of: number; met: number; benchmarks: number; text: string };
  measures: RatingMeasure[]; context: { text: string; source: RatingSource }[]; fixes: string[];
}

// ATS X-ray (GET /api/v2/resume/xray): the original upload vs JIA's CV, parsed alike in code
export type XraySpanKind = "head" | "lost" | "kw" | "contact" | "junk";
export interface XrayLine { t: string; spans: [number, number, XraySpanKind][]; seams: number[]; mixed: boolean }
export interface XraySide {
  file: string; kind: "pdf" | "docx" | "image" | "scanned"; score: number; lost: { points: number; what: string; why: string }[];
  lines: XrayLine[]; more_lines: number; order: "across" | "stream"; sections: { name: string; line: number | null }[];
  contact: { email: number | null; phone: number | null };
  layout: { columns: boolean; merged: number; tables: number; images: number; pages: number };
  keywords: { matched: string[]; missing: string[]; pct: number; names: Record<string, string> } | null; note: string; ocr: string;
}
export interface AtsXray { job: { id: string; title: string; company: string } | null; before: XraySide | null; before_reason: string; after: XraySide; delta: number | null }

// Unlock engine per project (attached as project.unlock on the Projects stage), computed in code over the searched listings
export interface UnlockJob { id: string; title: string; company: string; logo: string; chosen?: boolean }
export interface Unlock {
  total: number; now: number; after: number; gained: number; pct: number | null;
  new_skills: string[]; proves: string[]; examples: UnlockJob[];
  lift: (UnlockJob & { before: number; after: number })[];
}
export type UnlockProject = Project & { unlock?: Unlock };

// "What JIA did" activity log (GET /api/v2/trace)
export interface TraceStep { tool: string; label: string; summary: string; at: number; ms: number | null; status: "running" | "done" | "error" | "blocked"; kind: "ai" | "code"; ai_calls: number }
export interface Trace { steps: TraceStep[]; count: number; ai_calls: number; busy: boolean; spend_usd: number; model: string }

// The skill check's profile summary (GET /api/v2/brief/summary), read from the session in code
export interface BriefSummary {
  education: { school: string; degree: string; dates: string }[];
  experience: { title: string; org: string; dates: string; bullets: string[]; typed: boolean }[];
  projects: { name: string; bullets: string[]; tech: string[] }[];
  languages: string[]; certifications: string[]; other_skills: string[];
  location: string; months: number | null;
}

/** What the in-scope listings say: stated monthly pay in RM, the most-asked skills, posting freshness. */
export interface Market {
  listings: number; pay: { stated: number; low?: number; high?: number; median?: number };
  top_skills: { skill: string; count: number }[]; dated: number; fresh_14d: number; median_age_days: number | null;
}
