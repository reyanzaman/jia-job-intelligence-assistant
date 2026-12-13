# Unlockd: meet Pip, your internship agent

Students give Pip a one-minute brief: their CV (PDF, Word or a phone photo), the role they want, where they live and how far they can travel. Pip then runs the search on its own:
- reads the CV
- searches live Malaysian internship listings in the commute radius
- ranks the matches, with an explanation for each
- shows which portfolio project would open up the most extra roles (the **Unlock engine**)
- writes an ATS-friendly CV and cover letter for each top match

**The student checks the skills Pip found before it runs, and presses Submit on every application themselves.**

Plan and competition notes: [PLAN.md](PLAN.md) · Evaluation results: [EVAL.md](EVAL.md)

## Pip v2 (Dec 2026): the end-to-end career agent

The flow:
1. **Brief:** the user gives a CV, LinkedIn PDF, GitHub and portfolio, plus preferences, visa or work rights and location. The location is the current position or a chosen city with a radius, or anywhere.
2. **Search:** live search across job boards worldwide (Google Jobs per country, Adzuna, Remotive, Arbeitnow).
3. **Pick:** the user picks jobs.
4. **Analysis:** a skill-gap analysis, plus an **apply-now vs after-preparing chance** for each job (`unlockd/chance.py`).
5. **Prepare:** Pip's own classroom, built in under a minute. A locally drawn counsellor teaches one narrated module per gap, with slides, diagrams and examples, and a code-graded checkpoint after each module proves the skill and lifts the chance. As an opt-in extra, the student can also have the open-source OpenMAIC engine build a longer interactive class (simulation, debate) for the same job.
6. **Projects:** projects published to GitHub (repo + Pages).
7. **CV:** a JSON Resume editor with 4 ATS-safe templates, PDF/DOCX output, and an export for Reactive Resume.
8. **Interview:** a regular mock interview, or a **competitive interview** against three AI rivals judged by a blind panel.
9. **Apply:** cover letters and answers are prepared. Playwright fills the form and **stops for the user's approval** before submitting.

Design and API: [docs/specs/2026-12-11-pip-v2-design.md](docs/specs/2026-12-11-pip-v2-design.md), [docs/specs/api-v2.md](docs/specs/api-v2.md).

| Part | Where | Port |
|---|---|---|
| Web app (Next.js + CopilotKit/A2UI + Motion) | `web/` | 3000 |
| Pip API (FastAPI) | `unlockd/` | 8000 |
| Classroom (OpenMAIC 1.6, MIT) | `vendor/openmaic` (git clone, not committed) + Docker Postgres on 5434 | 3100 |

**Run it for the judges from this laptop.** This publishes it through Cloudflare quick tunnels; `DEMO_PASSCODE` must be set in `.env`:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\demo-up.ps1
```
The script prints the public link. Open it on any laptop and enter the passcode. Keep this laptop on power and Wi-Fi. New links take about a minute to start answering. `-NoClassroom` skips OpenMAIC: Pip's own classroom still works, and only the optional interactive class is hidden.

Checks: `python -m tests.test_core`, `python -m tests.test_prep` (offline), `python tests\arena_live.py` (live, about 2 US cents).

## Run it (v1)

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
copy .env.example .env          # fill in LLM_API_KEY (OpenAI) and JSEARCH_KEY
.venv\Scripts\python -m unlockd.jobs seed        # load the demo snapshot of real listings (about 20 API calls)
.venv\Scripts\python -m uvicorn unlockd.server:app --port 8000
```

Open http://localhost:8000 in Chrome or Edge. Voice input needs one of those two browsers. OCR needs [Tesseract](https://github.com/UB-Mannheim/tesseract/wiki) at its default path.

**Switching models is one line in `.env`:** `LLM_PROVIDER=gemini | openai | deepseek | openrouter`, plus that provider's `LLM_API_KEY`. The preset sets the API address, default model and prices for the spending cap. `LLM_MODEL` overrides the model, for example `gpt-6-luna`. The page header always shows the model that's live.

**Voice:** `TTS_PROVIDER=gemini | openai | browser`. Every clip is cached in `data/tts_cache`, so a rehearsed demo line never uses quota twice. If the voice API is out of quota, Pip waits until the reset time Google gives and switches to the device's most natural voice (Edge "Natural" voices are best). The page never shows an error.

**Use a key with billing turned on.** The Gemini free tier allows 15 chat requests a minute and 10 voice clips per model per day. The free tier may also let Google use the data, so test only with fictional CVs until billing is on.

**For judges:** "Use the sample student" on the brief page loads Aina, a fictional student with a phone photo of her CV. No real personal data is needed.

## Host it for the judges

```powershell
docker build -t pip-agent .
docker run -p 8000:8000 -e LLM_API_KEY=... -e LLM_API_KEY_BACKUP=... -e JSEARCH_KEY=... -e DEMO_PASSCODE=... pip-agent
```

The image includes Tesseract and the stored listings. Any Docker host works (Render, Railway, Fly). Set the keys and `DEMO_PASSCODE` in the host's dashboard; they are never copied into the image.

## How a mission runs

1. **Brief** (form): CV / LinkedIn PDF / typed skills, location + km radius, start month, work status, optional GitHub repo, and the "prepare my top 3" tick box. The role is optional: left blank, Pip picks the internship type where the student already qualifies for the most nearby roles (plain counting, so it can say exactly why), and the student can change it.
2. **Check**: Pip lists the skills it found, each with the evidence it came from. The student removes anything wrong. The search tools stay locked in code until this click.
3. **Mission** (fixed plan, every step shown live):
   - today's listings for the role, fetched live from Google Jobs while the student checked their skills (at most once per role every 6 hours, `LIVE_REFRESH_HOURS`; if the API is down, stored listings are used and the card says so)
   - search and match within the radius and target role
   - Unlock plan
   - a tailored CV, ATS X-ray and cover letter for each of the top matches
   - a summary Pip speaks, written only from the real results
4. **Pip keeps working, unasked**: while the student reads the results, Pip writes the full plan for the top Unlock project and an interview cheat sheet for the best match (likely questions, each with a talking point from the student's own CV), then says what it did. It never sends anything.
5. **Placement plan**: under the results, Pip lays out what to do next, in order: CV ready, send the applications, start the Unlock project, practise an interview for the top match, and learn what happens after an offer (offer letter, university placement forms, work permission for international students). Each step is one tap, and Pip ticks it off when it's done.
6. **Follow-ups**: the "Ask Pip" bar lets the AI choose tools for open questions: mock interviews, project briefs, more applications, a pasted job link or GitHub repo. Pip talks like a friendly senior student: it uses the student's name, reassures them when they're worried, and ends with one clear next step. It also reacts to progress: the first application sent, all of them sent (with what to do while waiting), and the whole plan done. A tap made while Pip is busy is queued, not lost, and the quick chips always offer the next unfinished step.
7. **Generative UI**: for structured answers Pip builds the interface itself, choosing from a fixed set of components: milestone timelines, checklists, comparison tables, score meters, callouts, interview question cards and next-step buttons. The server checks every field and the model never writes HTML. Mock interviews use a fixed tool (`interview_turn`) whose required fields are the score and coaching for each answer, so feedback can't be skipped.

## Test

```powershell
.venv\Scripts\python -m tests.test_core      # offline checks
.venv\Scripts\python -m tests.eval_live      # end-to-end on 3 fictional students; writes EVAL.md (about 5 US cents)
python tests/e2e_browser.py all              # clicks through the real app in Edge (needs Playwright; about 10 US cents)
```

The offline checks cover:
- skill extraction
- scam rules
- radius and role filters
- ranking
- the Unlock engine
- the no-invention guard
- ATS CV rendering and X-ray
- OCR of a photographed CV

## Job data

The language model never supplies job facts: listings come from the API, matching and Unlock numbers are computed in code, and the model only writes text from those results. Listings older than 60 days are hidden.

| Command | Source |
|---|---|
| (automatic) | Each search fetches that day's listings for the student's role |
| `python -m unlockd.jobs seed` | 10 common internship searches via JSearch (Google Jobs, which aggregates Hiredly, JobStreet, LinkedIn, Maukerja and others) |
| `python -m unlockd.jobs jsearch "data analyst intern"` | One extra search |
| `python -m unlockd.jobs greenhouse <company>` | A company's public Greenhouse board |
| `python -m unlockd.jobs url https://...` | One listing link. Students can also paste links to Pip |

LinkedIn profiles are never scraped. Students upload their own LinkedIn PDF.

## Code map

| File | What it does |
|---|---|
| `unlockd/agent.py` | Tools, the fixed mission plan, the follow-up tool-calling loop, and the confirmation lock |
| `unlockd/engine.py` | Commute radius, role relevance, ranking, and the Unlock engine (greedy set cover, no AI) |
| `unlockd/skills.py` | Skill vocabulary, keyword extraction, project templates, Malaysian places, scam rules |
| `unlockd/cv.py` | CV reading (PDF/DOCX/OCR), tailoring with the no-invention guard, DOCX+PDF output, ATS X-ray |
| `unlockd/jobs.py` | JSearch and Greenhouse fetchers, SQLite store, de-duplication |
| `unlockd/llm.py` | Model calls with a spending cap, rate-limit retry, and OpenAI voice |
| `unlockd/server.py`, `static/index.html` | FastAPI and the single-page app |

**Tools disclosed:**
- OpenAI gpt-6-luna (gpt-5.6-luna fallback), gpt-4o-mini-tts voices, gpt-image-2 (illustrated avatars)
- OpenMAIC (open-source AI classroom, MIT), optional: builds the longer interactive class only when the student asks. Pip's classroom, checkpoints and scoring are our own code; run locally on the same OpenAI key
- JSearch by OpenWebNinja (Google Jobs)
- Greenhouse public boards, GitHub public API
- Tesseract OCR, PyMuPDF, python-docx
- FastAPI
- Web Speech API (voice input)
- Playwright (browser tests), Docker
- Claude Code (Anthropic) as a coding assistant
