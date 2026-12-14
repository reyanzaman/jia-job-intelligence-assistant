# Jia v2 API contract (front end ↔ Python)

All routes live on the FastAPI app (`unlockd/server.py`, port 8000).

**Proxying:** the Next.js app (`web/`, port 3000) proxies `/api/*`, `/files/*`, `/demo/*` and `/agui` to it through `next.config` rewrites. The browser only ever talks to port 3000, so one tunnel URL is enough.

**Auth:** every call sends the header `X-Passcode` (the empty string when unset), plus the session `id`. An error returns `{detail: str}` with a 4xx status.

## Session state (GET /api/v2/state?id=…) — the single source of truth the UI renders

The page polls it every second while `busy` is true, otherwise after each action.

```jsonc
{
  "stage": "brief|search|jobs|analysis|prepare|projects|cv|interview|apply",
  "busy": false,
  "steps": [{"tool": "search_jsearch", "label": "Searching Google Jobs (Malaysia)", "state": "running|done|error|blocked", "summary": ""}],
  "profile": {"name": "", "email": "", "phone": "", "headline": "",
              "links": {"linkedin": "", "github": "", "portfolio": ""},
              "location": {"label": "Sepang, Malaysia", "lat": 2.83, "lon": 101.7},
              "radius_km": 40, "remote_ok": true, "anywhere": false,
              "countries": ["Malaysia"], "work_rights": ["Malaysia"], "roles": ["Data analyst"],
              "job_type": "internship|full-time|part-time|any", "salary_min": 0, "start_date": "2027-03",
              "months_experience": 0, "has_degree": true,
              "skills": [{"key": "python", "skill": "Python", "evidence": "CV: …"}]},
  "jobs": [JobCard],
  "selected": ["job_id"],
  "analysis": Analysis | null,
  "plan": {"job_id": "apply|prepare"},
  "course": {"job_id": "", "status": "idle|queued|running|succeeded|failed", "progress": 0, "message": "",
             "url": "", "embed_url": "", "scenes": 0, "checkpoints": {"sql": 80}},
  "projects": [Project],
  "resume": Resume,
  "applications": {"job_id": Application},
  "interview": {"job_id": {"readiness": 0, "turns": 0, "q": 1,
                "interviewer": {"name": "", "gender": "m|f", "voice": "", "face": "/faces/…webp", "voice_style": "", "started": 0}}},
  "spend_usd": 0.0, "model": "gemini-3.8-flash"
}
```

### JobCard
```jsonc
{"id": "js-…", "title": "", "company": "", "logo": "", "location": "", "country": "Malaysia", "lat": 3.1, "lon": 101.6,
 "distance_km": 12.4, "remote": false, "url": "", "source": "Google Jobs via JSearch (LinkedIn)", "posted": "2026-12-09",
 "salary": "", "fit": 0.67, "have": ["Python"], "missing": ["SQL"], "scam_flags": [],
 "chance": 6.1, "band": "Maybe", "grade": 3.2, "stops": [], "apply_kind": "form|email|external"}
```

### Analysis (after POST /api/v2/select)
```jsonc
{"radar": [{"skill": "SQL", "you": 0, "need": 3}],          // need: 3 critical, 2 high, 1 preferred (max over the selected jobs); you: 0 none, 1 listed, 3 proven
 "summary": {"jobs": 4, "avg_now": 7.2, "avg_prepared": 27.5, "gaps": 5, "prep_days": 11},
 "experience": {"months": 6, "needed_months": 0}, "strengths": ["Python (proven by 2 projects)"],
 "decisions": {"job_id": {"now": Chance, "prepared": Chance, "gain": 21.0,
                          "drivers": [{"label": "Skill match", "gain": 12.1}],
                          "gaps": [{"skill": "SQL", "importance": "critical"}], "prep_days": 8}}}
```
`Chance` is the output of `unlockd/chance.py` `chance()`: fit, grade, band, chance, range, stops, and factors[{key, label, score, weight, points}].

### Project
```jsonc
{"id": "p1", "title": "", "skills": ["SQL"], "brief": "", "steps": [{"title": "", "detail": ""}], "data": {"name": "", "url": ""}, "accept": [""], "ideas": [""], "status": "todo|building|done|published",
 "repo_url": "", "pages_url": "", "cv_line": ""}
```

### Resume
This is JSON Resume (jsonresume.org schema) with a design block:
```jsonc
{"basics": {"name": "", "label": "", "email": "", "phone": "", "url": "", "summary": "", "location": {"city": "", "countryCode": ""},
            "profiles": [{"network": "GitHub", "url": ""}]},
 "work": [{"name": "", "position": "", "startDate": "", "endDate": "", "highlights": [""]}],
 "education": [{"institution": "", "studyType": "", "area": "", "startDate": "", "endDate": "", "score": ""}],
 "projects": [{"name": "", "description": "", "url": "", "highlights": [""], "keywords": [""]}],
 "skills": [{"name": "", "keywords": [""]}], "certificates": [], "languages": [{"language": "", "fluency": ""}],
 "meta": {"template": "classic|modern|compact|elegant", "accent": "#1d4ed8", "font": "Georgia|Garamond|Times New Roman|Arial|Segoe UI|Trebuchet MS",
          "size": 10.5, "spacing": 1.0, "sections": ["summary", "work", "projects", "education", "skills"],
          "job_id": ""}}
```

### Application
```jsonc
{"job": JobCard, "status": "draft|filling|awaiting_approval|submitted|failed|manual",
 "cover_letter": "", "email": {"to": "", "subject": "", "body": "", "mailto": ""},
 "answers": [{"field": "Why do you want this role?", "value": ""}],
 "files": {"pdf": "CV-x.pdf", "docx": "CV-x.docx", "letter_pdf": ""},
 "screens": ["shot-1.png"],               // served from /files/<sid>/<name>; the newest is last
 "log": ["Opened listing", "Filled 9 fields", "Waiting for your approval"], "error": ""}
```

## Actions

| Route | Body | Effect |
|---|---|---|
| `POST /api/session` | – | new session (exists) |
| `POST /api/v2/brief` | multipart: `id`, `prefs` (JSON of the profile fields above, without skills), `cv?`, `linkedin?` (PDF), `extra?` (other profile PDF), `github` (username or repo URL), `portfolio` (URL) | reads documents and links; stage → `brief`; returns state with `profile.skills` for the user to check |
| `POST /api/v2/search` | `{id, remove: [skill keys]}` | confirms the skills, starts the background search over every source, then scores each job; stage `search` → `jobs` |
| `POST /api/v2/select` | `{id, job_ids}` | builds the Analysis for the first 15 (already-analysed picks stay in); the rest wait in `queue`; `batch` = `{n, of, size, left, unplanned}`; stage → `analysis` |
| `POST /api/v2/next-batch` | `{id}` | adds the next 15 queued jobs to the same analysis (plan choices kept); stage → `analysis` |
| `POST /api/v2/plan` | `{id, choices: {job_id: "apply" \| "prepare"}}` | jobs set to "prepare" go through course → projects; stage → `prepare`, or `cv` if all are "apply" |
| `POST /api/v2/course` | `{id, job_id}` | starts OpenMAIC generation for that job's gaps (falls back to Jia's built-in mini-course when OpenMAIC is unreachable) |
| `POST /api/v2/course/cast` | `{id}` | draws the random, region-matched classroom people (counsellor, two classmates, reviewer) into `course.people`, each with `name, gender, face, voice, voice_style`; a new course after a finished one draws new people; returns the state |
| `GET /api/v2/trace?id` | – | "What Jia did": the session's steps, newest last (max 300): `{steps: [{tool, label, summary, at, ms, status, kind: "code"\|"ai", ai_calls}], count, ai_calls, busy, spend_usd, model}` |
| `POST /api/v2/checkpoint` | `{id, skill, answers: [{q, a}]}` | AI-graded checkpoint quiz; stores a score in `course.checkpoints`; a score of 70+ marks the skill as proven ("Jia course checkpoint") |
| `POST /api/v2/course/checkpoint` | `{id, module, answers: [{q, a: option index}]}` | grades a module of Jia's own course (`course.modules`, each `{key, skill, title, goal, icon, slides, quiz}`) through the checkpoint route above; answer keys stay on the server; adds `why` to each feedback line |
| `POST /api/v2/quiz` | `{id, skill}` | returns `{questions: [{q, kind: "mcq\|short", options?}]}` for a checkpoint |
| `POST /api/v2/projects/starter` | `{id, project_id, token?, repo?, private?}` | a starter only (README plan with milestone checkboxes, data pointer, stub files with TODOs; no solution code): a GitHub repo when `token` is set, else a zip download. Status → `building`; proves nothing until `done` |
| `POST /api/v2/projects/done` | `{id, project_id, repo_url}` | the user built it themselves: Jia reviews the repo (existing `review_repo`) and rescores |
| `GET /api/v2/resume?id` / `POST /api/v2/resume` | `{id, resume}` | get, or save the user's edits (validated) |
| `POST /api/v2/resume/tailor` | `{id, job_id}` | AI-tailored resume for the job (no-invention guard) |
| `POST /api/v2/resume/render` | `{id}` | renders PDF + DOCX for the current resume and meta; returns `{pdf, docx, ats}` |
| `GET /api/v2/resume/preview?id` | – | HTML preview (same template the PDF uses), shown in an iframe |
| `GET /api/v2/resume/json?id` | – | JSON Resume download (for the Reactive Resume import) |
| `GET /api/v2/resume/xray?id&job_id?` | – | ATS X-ray, computed in code (no AI): the original upload and Jia's CV parsed alike; see "ATS X-ray" below |
| `POST /api/v2/apply/prepare` | `{id, job_ids}` | cover letter, answers, email and files per job; status `draft` |
| `POST /api/v2/apply/fill` | `{id, job_id}` | **local only:** Playwright opens the listing, fills the form, streams screenshots, stops before submit → `awaiting_approval` |
| `POST /api/v2/apply/submit` | `{id, job_id}` | **only from the user's click:** presses the final submit → `submitted` |
| `POST /api/v2/apply/status` | `{id, job_id, status}` | the user submitted it themselves, or tracking (`manual`, `submitted`, `interview`, `offer`, `rejected`) |
| `POST /agui` | AG-UI RunAgentInput | "Ask Jia" chat, mock interview and Q&A. Streams text plus A2UI surfaces (tool result `{a2ui_operations: […]}`) |
| `POST /api/tts` | `{id, text, voice, style}` | WAV, up to 1200 characters (gpt-4o-mini-tts, marin/cedar first). The arena prepares its lines' clips in the background (`llm.prefetch`), so these are usually cache hits; 204 when no voice works |

### ATS X-ray (GET /api/v2/resume/xray?id=…&job_id=…)
`unlockd/resume.py` `xray_compare` → `unlockd/cv.py` `xray_detail`. `before` is the student's original upload (the path
`agent.add_cv` keeps in `S["original_xray"]`), `after` is the PDF the current resume renders to; both are parsed the same
way. `job_id` is optional (default: the resume's tailored job, else the first selected job) and only adds keywords.
Cached per content hash (file bytes or resume JSON, plus the job's skills).
```jsonc
{"job": {"id": "", "title": "", "company": ""} | null,
 "before": XraySide | null,           // null when there's no original file
 "before_reason": "",                 // why: no CV uploaded / experience typed / file gone after a restart
 "after": XraySide, "delta": 39 | null}
// XraySide
{"file": "cv-ab12.pdf", "kind": "pdf|docx|image|scanned", "score": 61,
 "lost": [{"points": 15, "what": "Two columns", "why": "The text was read straight across both columns and mixed up: …"}],
 "lines": [{"t": "Sepang, Selangor EDUCATION", "spans": [[17, 26, "head|lost|kw|contact|junk"]], "seams": [17], "mixed": true}],
 "more_lines": 0, "order": "across|stream",   // across = a two-column page read line by line across the page
 "sections": [{"name": "Education|Experience|Projects|Skills", "line": 3 | null}], "contact": {"email": 1 | null, "phone": 2 | null},
 "layout": {"columns": true, "merged": 11, "tables": 0, "images": 0, "pages": 1},
 "keywords": {"matched": ["python"], "missing": ["tableau"], "pct": 67, "names": {"python": "Python"}} | null,
 "note": "",   // the honest limits for a photo, scanned PDF or Word file
 "ocr": ""}    // photo / scanned PDF only: what Jia's OCR recovered, for reference (an ATS sees no text)
```
Scoring (same rules as `cv.xray`, plus reading a two-column page across): −8 per missing standard heading, −10 no email,
−5 no phone, −15 columns, −10 tables, −5 images, −5 unreadable symbols; a photo or scanned PDF scores 5.

## Competitive interview (unlockd/arena.py)

The user and three AI rivals with similar profiles answer the same four questions. A blind panel scores them, and code picks the winner. `state.arena` holds:

```jsonc
{"job_id": "", "title": "", "company": "", "where": "", "year": "2026",
 "interviewer": {"name": "", "title": "", "style": "", "voice": "Achird"},
 "candidates": [{"key": "user", "name": "Aina", "you": true},
                {"key": "rival_strong|rival_peer|rival_talker", "name": "", "background": "", "months": 4, "skills": [""], "style": "", "voice": "Puck|Leda|Sulafat"}],
 "questions": [{"kind": "behavioural|technical|situational|why", "text": ""}],
 "turn": 0, "status": "answering|judging|done",
 "rounds": [{"q": {...}, "answers": {"user": "", "rival_strong": "", "rival_peer": "", "rival_talker": ""},
             "delivery": {"spoken": true, "words": 80, "fillers": 2, "wpm": 140, "pace": "good"},
             "probes": {"rival_peer": {"q": "", "a": ""}}, "asks": [{"to": "rival_strong", "q": "", "a": ""}],
             "challenge": {"from": "rival_talker", "q": "", "a": null, "status": "running|ready|error"}}],
 "result": {"winner": "Wei Ming", "you_won": false, "rank": 4, "market_note": "",
            "board": [{"key": "", "name": "", "you": false, "total": 87.5,
                       "criteria": [{"key": "content|fit|technical|communication", "label": "", "score": 9}],
                       "strength": "", "weakness": "", "notes": ["one line per question"], "tips": ["", "", ""]}],
            "why": [{"vs": "Aishah", "you": false, "margin": 9.5, "edges": ["Answer quality: 9 vs 8"]}]}}
```

| Route | Body | Effect |
|---|---|---|
| `POST /api/v2/arena/start` | `{id, job_id}` | builds the rivals, the interviewer and 4 questions (about 7 s). Names, genders, voices and personas (`persona: {vibe, traits}`) are drawn fresh in code from one shared per-country pool (unlockd/arena.py), each with a matching portrait `face` (web/public/faces/) and a TTS `voice_style`; `est_minutes` is computed |
| `POST /api/v2/arena/answer` | `{id, answer, seconds?, spoken?, probed?}` | the user's answer to the current question. Rivals' answers were prepared in the background when the question was shown, so they come back at once. A vague first answer may instead return `{probe}` (the interviewer cuts in, decided in code, at most 2 per interview); resend with `probed: true`. After the last question status is `judging`. Already finished: returns the state with `finished: true` |
| `POST /api/v2/arena/ask` | `{id, key, question}` | the user questions a rival about the latest round (once per rival per round, 3 per interview); the reply joins that rival's transcript for the blind judge |
| `POST /api/v2/arena/reply` | `{id, answer}` | the user's reply when a rival questioned them (`rounds[i].challenge`; `peer_plan`, code-decided: at most one candidate question a round, the user in ~75% of interviews, rival-to-rival `rounds[i].peer` in ~50%); empty = declined (`declined: true`, a fixed 3-point deduction on the result, `board[].adjust`) |
| `POST /api/v2/arena/judge` | `{id}` | the verdict once status is `judging` (called by the page after the last round; safe to retry on 503) |
| `GET /api/v2/arena?id` | – | `{arena}` |

A 503 response means the AI service is busy. The UI keeps the typed answer and offers "Send again".

The regular interview stays the Jia chat mock interview: `/agui`, "Run a mock interview for job <id>".


## Unlock engine (unlockd/engine.py, v2.unlock_for)

On the projects stage each project carries `unlock`, computed in code over every in-scope listing the student searched (`v.pool`): `{total, now, after, gained, pct, new_skills, proves, examples: [{id, title, company, logo, chosen}], lift: [{id, title, company, logo, before, after}]}`. `pct` is null when the student qualifies for 0 listings now; a project that opens nothing reports `gained: 0` and shows what it proves instead.

## Brief extras (unlockd/v2.py, no AI calls)

- `GET /api/v2/sample/preview?id=…&page=0` → PNG of the last sample student's CV (from `GET /api/v2/sample`), rendered with PyMuPDF; header `X-Pages`. 400 before a sample is loaded.
- `GET /api/v2/brief/summary?id=…` → `{education[], experience[{title, org, dates, bullets, typed}], projects[{name, bullets, tech}], languages, certifications, other_skills, location, months}`, read from the session's CV.
- `POST /api/v2/brief/more {id, text}` → state. "Anything else Jia should know?": the text is added to the typed experience and parsed by the same `_experience` code (skills found in code, each line kept as evidence); adds the step "Reading what you added".
