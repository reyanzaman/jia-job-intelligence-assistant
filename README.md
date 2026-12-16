# Meet Jia, your internship agent

**Jia** (Job Intelligence Assistant) is an AI career agent for every job seeker. Give it your CV (PDF, Word or a phone photo) and what you're looking for, and it:
- reads your CV and lists the skills it found, with the evidence for each, so you can fix anything wrong
- searches live job listings near you or anywhere (Google Jobs, Indeed, Adzuna, Remotive, Arbeitnow)
- ranks the matches and shows your chance of getting each job now, and after preparing
- teaches the skills you're missing in a short interactive class
- suggests portfolio projects that open up the most extra jobs
- writes an ATS-friendly CV and cover letter for each job
- runs mock interviews, with voice
- prepares your applications. **You check and submit every one yourself.**

**Get started:** [SETUP.md](SETUP.md). Install Python and Node.js, add two keys, then double-click **Start Jia.cmd** (Windows).

## How it works

1. **Brief:** your CV, LinkedIn PDF, GitHub and portfolio, plus your preferences, work rights and location: where you are now, a chosen city with a radius, or anywhere.
2. **Search:** live listings from job boards in your countries.
3. **Pick:** you choose the jobs you like.
4. **Analysis:** your skill gaps, and your chance for each job if you apply now or after preparing.
5. **Prepare:** a class built in under a minute. A counsellor teaches one narrated module per gap, with slides and examples. AI classmates ask questions, each module has a practice lab, a checkpoint graded by code proves the skill, and the course ends with a debate.
6. **Projects:** project ideas with a full handbook, published to GitHub (repo and Pages).
7. **CV:** an editor with 4 ATS-safe templates, PDF and Word output, and an ATS X-ray.
8. **Interview:** a regular mock interview, or a competitive one against three AI rivals judged by a blind panel.
9. **Apply:** a pack per job (tailored CV, cover letter, answers) ready to paste into the real listing. You submit; Jia tracks each application.

**The AI writes the words; code computes the facts.** Listings come from the job APIs, and matching, scores, distances and chances are calculated in code. The model only writes text from those results, and never invents a job, a skill or a qualification. Only listings a live search returned in the last day, and posted in the last 30 days, are shown. LinkedIn profiles are never scraped: you upload your own LinkedIn PDF.

**Try it without your own CV:** "Use the sample student" on the first page loads a fictional student.

## Settings (`.env`)

| Setting | What it does |
|---|---|
| `LLM_API_KEY` | Your OpenAI key (required) |
| `JSEARCH_KEY` | Your OpenWebNinja key for live listings (required, https://www.openwebninja.com). Subscribe it to **JSearch** for Google Jobs, and to **Real-Time Indeed Data** (free tier) for Indeed |
| `LLM_PROVIDER` | `openai` (default), `gemini`, `deepseek` or `openrouter`. `LLM_MODEL` overrides the model |
| `TTS_PROVIDER` | Jia's voice: `openai` (default), `gemini`, or `browser` (your device's own voice, free) |
| `SPEND_CAP_USD`, `SESSION_CAP_USD` | Stop spending at these totals, overall and per session |
| `DEMO_PASSCODE` | Optional. Set it to ask visitors for a passcode before they can use Jia |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | Optional. Adds Adzuna listings in the countries it covers |

## Share it online

**From your computer, with a fixed link (free):** sign up at https://ngrok.com, set your token once (`ngrok config add-authtoken <token>`), then double-click **Start Jia.cmd**, or run:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\demo-up.ps1
```
It prints a link that stays the same every time. Set `DEMO_PASSCODE` in `.env` if you don't want strangers using your API keys. Keep the computer on and online while people use it.

**On a server, with Docker:**
```sh
docker build -t jia .
docker run -p 7860:7860 --env-file .env jia
```
Then open http://localhost:7860, or the server's address. The image includes OCR and the stored listings; your keys stay in `.env` and are never copied into the image. `scripts/deploy-hf.py` uploads it to a Hugging Face Space (needs a PRO plan).

## Parts

| Part | Folder | Port |
|---|---|---|
| Web app (Next.js, React, CopilotKit) | `web/` | 3000 |
| Jia API (Python, FastAPI) | `unlockd/` | 8000 |

| File | What it does |
|---|---|
| `unlockd/v2.py` | The app's API: brief, search, analysis, preparation, CV, interview and apply |
| `unlockd/engine.py` | Distance, role matching, ranking, and the Unlock engine (no AI) |
| `unlockd/chance.py` | The apply-now and after-preparing chance for each job |
| `unlockd/jobs.py` | Job fetchers (JSearch, Adzuna, Remotive, Arbeitnow, Greenhouse), SQLite store, de-duplication |
| `unlockd/cv.py`, `unlockd/resume.py` | CV reading (PDF, Word, OCR), tailoring with a no-invention check, PDF and Word output, ATS X-ray |
| `unlockd/classroom.py` | The interactive class |
| `unlockd/arena.py` | The competitive interview against AI rivals |
| `unlockd/apply.py` | Application packs (the student applies themself; no auto-fill) |
| `unlockd/llm.py` | Model calls with spending caps, retries, fallback and voice |

Design and API notes: [docs/specs](docs/specs).

## Test

```powershell
.venv\Scripts\python -m tests.test_core      # offline checks, no keys needed
.venv\Scripts\python -m tests.test_prep      # offline checks
python tests\e2e_browser.py all              # clicks through the real app (needs Playwright and keys; about 10 US cents)
```

## Built with

- OpenAI gpt-6-luna (gpt-5.6-luna fallback), gpt-4o-mini-tts voices, gpt-image-2 (illustrated avatars)
- JSearch and Real-Time Indeed Data by OpenWebNinja (Google Jobs and Indeed), Adzuna, Remotive, Arbeitnow, Greenhouse public boards, GitHub public API
- Tesseract OCR, PyMuPDF, python-docx
- Python, FastAPI, SQLite; Next.js, React, CopilotKit and the AG-UI protocol; Web Speech API (voice input)
- Playwright (browser tests), Docker (optional), ngrok (optional sharing)
- Claude Code (Anthropic), running Claude Opus, used to develop the project

Only fictional people appear in the samples and tests.
