# Pip v2: end-to-end career agent (design)

Status: draft for owner approval (11 Dec 2026). The competition deadline is 16 Dec. The plan below is staged so a demoable build exists after each phase.

## 1. Goals

The flow runs from one brief to submitted applications:

1. **Brief.** The user drops a CV and adds LinkedIn (PDF export), GitHub and portfolio links. They set preferences: role(s), work type, salary floor, visa or work-authorisation status per country, and location. Location is either the current location (browser geolocation) with a radius, a chosen city with a radius, or "anywhere / remote". It is not limited to Malaysia.
2. **Search.** Live jobs come from several boards globally and in Malaysia.
3. **Pick.** A job board with checkboxes and "select all". The user picks the jobs to pursue.
4. **Analyse.** Analytics compare skills, experience, education and evidence with each picked job's requirements.
5. **Decide.** For each job, Pip shows the gaps and two numbers: the **chance if you apply now** and the **chance after preparing** (section 4). The user chooses "Apply now" or "Prepare first".
6. **Prepare (classroom).** An OpenMAIC-style guided course, generated from the gaps:
   - slide lectures with narration, spotlight and laser actions;
   - quizzes with AI grading;
   - interactive HTML simulations;
   - project-based learning;
   - classroom discussion (a counsellor plus AI candidates);
   - a roundtable debate (counsellor, AI candidates and the user);
   - open Q&A;
   - voice in and out throughout.
7. **Publish projects.** A finished project is pushed to the user's GitHub (repo + README + GitHub Pages demo) and added to their profile as evidence. The scores are then recomputed.
8. **CV.** A built-in ATS-safe resume editor with design presets and manual customisation. It exports PDF, DOCX and JSON Resume, and has an "Open in Reactive Resume" import.
9. **Interview.** An AI mock interview with voice, per job.
10. **Apply.**
    - Pip writes a tailored cover letter.
    - Locally, a Playwright assistant opens each listing, fills the form and **stops before submit**. The user approves ("Submit for me") or submits themselves.
    - On the hosted demo, the fallback is an answers pack plus email apply.

Kept from v1 (proven in EVAL.md): the LLM writes words and code computes facts; the no-invention guard; the confirmation gate before market tools; spend caps; the passcode; scam flags.

## 2. Architecture (owner decisions, 11 Dec)

```
 Browser ── Next.js app (web/, React + CopilotKit, A2UI standardUI + custom Pip catalog)   [laptop :3000]
              │  /api/copilotkit  (CopilotKit runtime → HttpAgent, AG-UI)
              ▼
          Pip agent API (FastAPI, Python, existing unlockd/)                                [laptop :8000]
              │  jobs, scoring, CV, letters, interview, TTS, Playwright (local only)
              ├──► OpenMAIC (fork, Next.js)  classroom generation + player                  [laptop :3100, local Postgres]
              └──► Job boards: JSearch (Google Jobs, global), Adzuna, Remotive, Arbeitnow, Greenhouse/Lever boards
```

- **Front end:** `web/` is a new Next.js App Router app. CopilotKit renders A2UI surfaces that the agent emits. The fixed screens use the same A2UI components:
  - brief, job board, analytics, decision, CV editor, application review.
  - Custom Pip catalog components extend standardUI: `JobCard`, `ChanceDial`, `SkillGapRadar`, `CVPreview`, `ApplyQueue`, `PipAvatar`.
- **Agent:** the existing Python package gains an AG-UI endpoint (`/agui`). It streams text, tool steps (as AG-UI step events, replacing `/api/progress` polling) and A2UI surface messages.
- **Classroom:** a fork of OpenMAIC deployed to Vercel with Neon. Pip calls its generation API with a requirements document built from the gaps and links the user into the classroom player. Custom agent personas: **Counsellor Maya** (teacher), **Candidate Arif** (strong, confident), **Candidate Lin** (anxious and detail-focused), each with its own voice. The user joins as a participant. *(Integration details: section 7, filled from research.)*
- **Data:** v1 keeps state in memory and SQLite. v2 needs users to come back across days (courses, projects), so the session state moves to Neon Postgres (one `sessions` JSONB table). Job listings stay in SQLite inside the image, and the live fetch writes there as well.

### Hosting for the judges (owner's request, 11 Dec): run on the owner's laptop, publish through a tunnel

The judges use a different laptop somewhere else, so everything runs on the owner's laptop and is put on the web with **Cloudflare Tunnel** (`cloudflared` is already installed):

| Service | Local | Public |
|---|---|---|
| Pip web (Next.js, which also proxies `/agui` and `/files` to the Python API) | :3000 | tunnel 1 → `https://<random>.trycloudflare.com` |
| Pip API (FastAPI) | :8000 | via the web proxy only |
| OpenMAIC (Next.js, local PostgreSQL 18 instead of Neon) | :3100 | tunnel 2 |

- **One start script:** `scripts/demo-up.ps1` does four things:
  - starts the services;
  - opens both tunnels;
  - writes the public OpenMAIC URL into Pip's config so classroom links work from anywhere;
  - keeps Windows awake (`powercfg /requestsoverride`, or the "keep awake" setting) and prints the judge link and passcode.
- **Quick tunnels** need no account, but the URL changes on each restart. A named tunnel with a fixed hostname needs a Cloudflare account and a domain. That is optional; the owner chooses.
- **The passcode stays mandatory** whenever a tunnel is open.
- **The Playwright auto-fill runs on the laptop.** The judges watch it through screenshots streamed into the Apply panel and press Approve or Submit from their machine.
- **Fallback:** the recorded video. (The Render v1 deployment was removed on 12 Dec 2026.)
- **Vercel + Neon** remain possible later. Nothing in the design depends on the laptop except where it runs.

## 3. Job search (global)

| Source | Coverage | Key |
|---|---|---|
| JSearch (Google Jobs) | global, `country` param per user preference | existing `JSEARCH_KEY` |
| Adzuna API | 19 countries incl. SG, GB, US, AU, IN | free app id/key |
| Remotive, Arbeitnow | remote and EU, public JSON | none |
| Greenhouse / Lever boards | company career pages | none |
| Pasted link | anything | none |

The geography filters cover three cases: radius around a geolocated point or a typed city (geocoded once with Nominatim, cached), country lists, and remote. Visa status filters out jobs that state "must have the right to work in X" when the user lacks it, and flags "visa sponsorship available".

## 4. Chance-of-success model (computed in code, explained in UI)

career-ops scores holistically on a 1 to 5 scale. Its dimensions are CV match, alignment with the user's target roles, compensation, culture and red flags, and red flags work as hard stops. Pip borrows its bands (Strong apply 4.5+, Apply 4.0+, Maybe 3.0+, Skip below 3.0) and its rules:
- importance tiers per requirement (critical, high, preferred);
- hard stops that force Skip;
- "signal over volume".

To stay reproducible, Pip computes a weighted score in code rather than asking the model for one.

| Factor | Weight | Measured from |
|---|---|---|
| Required-skill coverage (critical ×2, high ×1.5, preferred ×1) | 30 | job skills vs profile skills |
| Evidence strength | 12 | each matched skill backed by a project, job, repo or certificate vs "listed only" |
| Experience and level fit | 15 | months of relevant experience vs required years, intern/junior/senior keywords |
| Education fit | 6 | degree field and level vs requirement |
| Work authorisation and location | 10 | visa status vs country, distance vs radius, remote. **Hard stop** if the job needs a work right the user lacks and offers no sponsorship |
| Application quality | 10 | ATS X-ray score of the CV that would be sent, tailored letter yes/no |
| Interview readiness | 7 | mock interview score (0 if never practised) |
| Competition and freshness | 6 | posting age, applicant count when the board gives it, remote = more competition |
| Search momentum | 4 | applications already sent this week (diminishing returns past about 10, the career-ops "signal over volume" rule) |
| Red flags | hard stop | scam rules (existing `scam_flags`) |

- **Score to chance:** the 0 to 100 fit score maps through a logistic curve calibrated to typical intern response rates. Cold applications get about 2 to 8 % interview callbacks, and strong, prepared matches get about 35 to 40 % (hard cap 45 %; sources in `unlockd/chance.py`). The result is shown as a range ("about 9 to 14 %") plus the career-ops band. The UI says this is an estimate, not a promise.
- **"After preparing":** the same function runs on a simulated profile:
  - gap skills covered by the course become evidenced (when the user finishes its quiz above 70 % and publishes the project);
  - the ATS score rises to the tailored-CV value;
  - interview readiness is set to the median after the mock interview.
- **Decision card:** both numbers, the delta, the time cost of preparing (course length estimate), and the top three factors that drive the difference.
- **Check:** `tests/test_core.py` gains an assert-based check of the monotonicity and hard-stop rules.

## 5. Design system ("Apple design" skill + owner's request for rich animation)

- **Type:** a system-ui / SF stack via `font: 100%/1.5 system-ui`.
  - Display headings use `clamp(2rem,5vw,4rem)`, line-height 1.05 and letter-spacing -0.02em.
  - The type scale is 12 / 13 / 15 / 17 / 20 / 24 / 34 / 48, in rem.
- **Spacing and shape:** an 8-pt spacing grid, card radius 20, control radius 12, and 44 px minimum touch targets.
- **Materials:** the translucent toolbar and sheets use `rgba(255,255,255,.6)` with `blur(20px) saturate(180%)`. Solid fallbacks apply under `prefers-reduced-transparency`.
- **Motion:** Motion (framer-motion) springs.
  - The default is `bounce 0, duration .4`. Sheets use damping 0.8 / response 0.3. Press feedback is `scale(.97)` at 100 ms, triggered on pointer-down.
  - Shared-layout transitions run between stages (a job card grows into the analysis view, and the chance dial morphs into the decision card).
  - Under `prefers-reduced-motion`, everything falls back to 200 ms opacity cross-fades.
- **Graphics per stage:** each stage gets an illustration or animated graphic, done with SVG and Lottie-free CSS/Motion.

| Stage | Graphic |
|---|---|
| Brief | Pip avatar plus a document "scan" animation over the uploaded CV |
| Search | globe or map with job pins dropping in |
| Board | animated fit rings |
| Analysis | skill radar plus gap bars |
| Decision | twin chance dials |
| Classroom | stage with avatar seats that light up on whoever is speaking |
| Projects | build progress plus a GitHub publish confetti tick |
| CV | live paper preview |
| Interview | voice waveform |
| Apply | queue with per-job status lanes |

- **Journey rail:** a persistent rail across 8 stages (Brief, Jobs, Analysis, Prepare, Projects, CV, Interview, Apply) shows progress. Every stage is revisitable.

## 6. Safety rules (unchanged in spirit)

- Pip never submits without the user's click. The Playwright assistant stops at the final submit button and shows a screenshot for approval. It runs locally only.
- Logins and CAPTCHAs on job sites are handed to the user.
- LinkedIn is never scraped. The user uploads the profile PDF.
- GitHub publishing uses the user's own token or OAuth. Pip shows the repo name and visibility before creating it.
- Fictional demo data only (Aina).

## 7. OpenMAIC and CopilotKit integration details

### OpenMAIC (MIT, v1.6.0, github.com/THU-MAIC/OpenMAIC)
- **Vercel is not an option:** from version 1.2 OpenMAIC needs a long-running Node process and PostgreSQL. This confirms the laptop plan. It runs in `vendor/openmaic` (a git clone, not committed into this repo). It uses `DATABASE_URL`, pointing at local PostgreSQL 18 (a new `openmaic` database), and `OWNER_SINGLE_USER=true`, so Pip's server calls and the judge's browser share one owner.
  - **`ACCESS_CODE` is set** while the tunnel is open.
  - **Pip's server logs in** through `/api/access-code/verify` and keeps the cookie.
  - **Embedding:** `ALLOWED_FRAME_ANCESTORS` is set to Pip's tunnel origin at build time, so the classroom can be embedded.
- **Personas:** once at start-up, Pip creates its custom agents with `POST /api/agents`:

  | Agent | Role | Persona |
  |---|---|---|
  | **Maya** | `teacher` | career counsellor; slides, whiteboard, spotlight and laser |
  | **Arif** | `student` | confident AI candidate; challenges assumptions in debates |
  | **Lin** | `student` | careful AI candidate; asks the clarifying questions an interviewer would |
  | **Sam** | `assistant` | technical reviewer for projects and simulations |

- **Course generation:** `POST /api/generation-runs` with:
  - `requirement`: a brief Pip builds from the gap analysis. It names the target job(s), the gap skills ranked by importance, and the user's current level and evidence. It asks for, in order:
    1. slide lectures;
    2. a quiz per skill;
    3. one interactive simulation;
    4. a PBL project that becomes the portfolio project;
    5. a closing roundtable debate on a job-relevant question.
  - `agents: {mode:"preset", agentIds:[maya, arif, lin, sam]}`
  - `learnerProfile: {nickname, bio}`
  - `outlineReview: "auto"`
- **Polling and launch:** Pip polls `/api/generate-classroom/<jobId>` (or the SSE events) and streams the progress into the Prepare stage. It then opens `/classroom/<stageId>` embedded in Pip, with a "full screen" button that opens the OpenMAIC tunnel URL.
  - Roundtable debate, Q&A and discussion are built into OpenMAIC's classroom chat (a Director loop).
  - Voice is OpenMAIC's own TTS and ASR. Pip configures `TTS_GOOGLE_*` or OpenAI from the existing key, with the browser voice as the fallback.
- **Quiz results flow back to Pip** for the "after preparing" score. The plan is to read the classroom's learner state through OpenMAIC's API after the session. If that proves fragile, the fallback is a short Pip-side checkpoint quiz (AI-graded, reusing `interview_turn`-style scoring) at the end of each course.

### CopilotKit / A2UI (as built)
- **Transport:** the web app's route `web/app/api/copilotkit/[[...slug]]/route.ts` runs CopilotKit's v2 runtime with one `HttpAgent` per request. It forwards `X-Passcode` and `X-Pip-Session` to the Python endpoint `POST /agui` (`unlockd/agui.py`), which speaks the AG-UI protocol (`ag-ui-protocol` 1.0).
- **Agent loop:** `/agui` runs the existing `agent.turn` in a worker thread and streams its progress as AG-UI step events, its reply as text-message events, and any `render_ui` card as a tool-call result.
- **A2UI:** cards become A2UI v0.9 operations (`createSurface`, `updateComponents`, `updateDataModel`) on the basic catalog, sent as `{"a2ui_operations": [...]}`. Questions become a text field plus a button whose action is `answer`; choices become buttons whose action is `choose`. A click comes back as a user message `A2UI user action: {...}`, which `_action_text` turns into plain text for the agent.
- **Where it is used:** the "Ask Pip" side panel and the regular mock interview. The journey stages call the REST routes in `docs/specs/api-v2.md` directly, because they are fixed screens, not agent-composed ones.
- **Checkpoint fallback (chosen):** checkpoint quizzes live in Pip (`unlockd/prep.py`), not in OpenMAIC's learner state. A score of 70+ marks the skill as proven, and that feeds the chance model.

## 8. Delivery phases (status 12 Dec)
1. **Backend v2 (done):** global search, the chance model, the analysis, the plan, and the routes in `unlockd/v2.py`.
2. **Prepare (done):** OpenMAIC courses with a slide fallback, checkpoints, projects with GitHub publish, the resume builder, and application packs with Playwright fill that stops before submit.
3. **Interview (done):** a regular interview over AG-UI/A2UI and the competitive arena (`unlockd/arena.py`), with a blind panel and a winner computed in code.
4. **Web app (done):** Next.js plus CopilotKit; eight stages; motion that respects reduced-motion settings.
5. **Hosting (done, needs a passcode):** `scripts/demo-up.ps1` runs the API, the web app and the classroom, then publishes them through Cloudflare quick tunnels.
6. **Verified 12 Dec in the browser:** the full journey with the fictional student, from the brief through drafted application packs. The real submit path is still untested live, on purpose.
