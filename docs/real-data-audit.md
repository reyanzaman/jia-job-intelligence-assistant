# Real-data audit: every number Jia shows (outside the interview arena)

Audited 13 Dec 2026. This covers every hard-coded statistic, benchmark, time estimate and fact-stating sentence in the backend (`unlockd/`) and the stage UIs (`web/components/stages`, `web/components/graphics`). The interview arena (`arena.py`, `Arena.tsx`, `Interview.tsx`) is audited separately.

Status key:
- **Cited**: from a real, published source. The URL is below, in the code, and on screen where the number is shown.
- **Computed**: counted in code from the listings in the student's own session.
- **Estimate**: Jia's own modelling choice, with no study behind it. The UI and the code label it as an estimate.

## 1. Numbers counted from the student's own listings

| Claim on screen | Where | Status | How |
|---|---|---|---|
| "N jobs, scored for Aina" and the per-job fit, distance and posted date | `v2.run_search`, `Jobs.tsx` | Computed | From live JSearch (Google Jobs), Adzuna, Remotive and Arbeitnow listings, filtered by radius and country |
| **New:** "From the N listings in your search: most asked SQL (24), Excel (19)…" | `engine.market` (engine.py:153), `Jobs.tsx` MarketFacts | Computed | Counts skills across every in-scope listing, not just the 40 shown |
| **New:** "Pay: 9 of 152 state an allowance, RM500–RM1,600 a month (median RM1,000)" | `engine.pay` (engine.py:141) | Computed | Reads "RM/MYR amount" from the listing's text or salary field, only when it sits next to "month / monthly / allowance / stipend / salary" and falls between RM300 and RM10,000. If no listing states pay, the screen says so. Measured on the 13 Dec snapshot of 152 MY listings: 9 stated pay, RM500–1,600, median RM1,000 |
| **New:** "Freshness: 22 of 152 posted in the last 14 days; median age 22 days" | `engine.market` | Computed | From each listing's `posted` date |
| **New:** gap bars: "critical · 9 of 15 jobs" | `v2.analyse` radar `asked`, `Analysis.tsx` | Computed | How many of the student's picked jobs ask for that skill |
| Unlock meter: "You qualify for 3 internships now → 12 after this project", the dots and the lifted chances | `v2.unlock_for`, `UnlockMeter.tsx` | Computed | Greedy set cover over the session's listing pool. "Qualified" means having 70% of a listing's skills (`engine.QUALIFIED`, an estimate) |
| CV "Keywords from your jobs: 64% (7 of 11)" | resume.py:705 | Computed | Coverage of the picked listings' skills. The 70% target is labelled "Jia's own target" |
| Listings older than 60 days are hidden | jobs.py:239 | Estimate | A rule of thumb that old listings are likely filled. Not shown as a fact |

## 2. Cited figures

| Claim | Where | Source |
|---|---|---|
| MySIP internships pay at least RM600 a month (degree, master's, professional certificate) or RM500 (diploma); TalentCorp reimburses RM300 / RM250 | `Jobs.tsx` MarketFacts (new), agui context (new), v2.py:803 comment | HR Ministry via NST, 19 Mar 2024: https://www.nst.com.my/amp/business/home/2024/03/1028999/hr-ministry-empowers-young-talents-four-internship-incentives (also https://www.mynext.my/mysip) |
| Government offices and GLCs pay interns at least RM800 a month | same | Ministry of Finance press citation, 14 Jul 2023 (PM Anwar, Budget 2024 engagement): https://mof.gov.my/portal/en/news/press-citations/glcs-gov-t-offices-to-pay-minimum-rm800-in-apprenticeship-allowance-anwar |
| Malaysia: 92.5% of 2024 graduates were employed (87.2% from private HEIs) | resume.py:727 | MOHE Graduate Tracer Study 2024, chapter 7 (checked against the PDF table: 214,398 of 231,841 = 92.5%; private HEIs 62,919 of 72,192 = 87.2%): https://mohe.gov.my/en/download/statistics/2024-4/1708-bab-7-tracer-study-2024-pdf/file |
| 72% of Malaysian employers say graduates are unprepared | resume.py:728 | TalentCorp 2025 survey via Bernama: https://bernama.com/en/news.php?id=2636806 |
| 97.8% of Fortune 500 companies use an ATS | resume.py:619, 725 | Jobscan 2025: https://www.jobscan.co/blog/fortune-500-use-applicant-tracking-systems/ |
| 26% of resumes have 5+ quantified bullets; 36% have none | resume.py:681 | Cultivated Culture, 125,484 resume scans (vendor): https://cultivatedculture.com/stats/ |
| 475–600-word resumes got about 2× the interviews; 77% fall outside that range | resume.py:686 | TalentWorks, 6,305 applications (vendor), via Cultivated Culture: https://cultivatedculture.com/stats/ |
| 48% include a LinkedIn link; 13.5% vs 7.9% callbacks | resume.py:691 | ResumeGo via Cultivated Culture. **Fixed:** the copy said "with one vs without", but the study compared a link to a *complete* profile against no link, so the copy now says that. Same study as Fortune 2019: https://fortune.com/2019/03/28/job-applicants-with-a-comprehensive-linkedin-profile-71-more-likely-to-get-interviews-study-says |
| Recruiters preferred two-page entry-level resumes 1.4× | resume.py:695 | ResumeGo 2018, 482 recruiters (simulated): https://www.resumego.net/research/one-or-two-page-resumes/ |
| What employers seek on resumes: problem solving 88.3%, teamwork 81.0%, written communication 77.1%, initiative 73.7% | resume.py:710 | NACE Job Outlook 2025: https://naceweb.org/talent-acquisition/candidate-selection/what-employers-seek-on-a-resume |
| 77% of hiring managers call typos an instant deal breaker | resume.py:714 | CareerBuilder / Harris Poll 2018: https://azbigmedia.com/business/workforce/employers-share-most-outrageous-resume-mistakes |
| Recruiters' first look lasts about 7.4 seconds | resume.py:717 | Ladders eye-tracking 2018 (vendor): https://www.hrdive.com/news/eye-tracking-study-shows-recruiters-look-at-resumes-for-74-seconds/541582/ |
| Callback-chance top end: a tailored cover letter gave 16.4% vs 10.7% callbacks; a complete public profile 13.5% vs 7.9%; a tailored CV 18% vs 10% | chance.py:133-140 (code comment; the UI calls the chance an "estimate") | ResumeGo cover-letter study: https://resumego.net/research/cover-letters ; the Fortune link above ; Kickresume 2024 (vendor, 204 applications) |

## 3. Estimates (no study behind them; labelled honestly)

| Claim | Where | What changed |
|---|---|---|
| Interview-callback chance per job (1–45%) | chance.py:141-147 | A logistic over a weighted fit score. The weights (chance.py:11), the 45% ceiling and the curve's midpoint are Jia's calibration; the sources in section 2 only anchor the top end. **Changed:** it now shows whole percents (it used to show "12.3%", false precision), with a floor of 1%. The range is ±25%, also rounded. The UI already says "Jia's estimate of an interview callback, not a promise" |
| Prepared chance assumes the 3 most important gaps get learned, plus ATS 92, a cover letter and interview readiness 75 | chance.py `prepared()` | Kept as recalibrated, with no cited reason to change it |
| **Days to prepare** | chance.py:204 `prep_days` | **Changed:** there were two different guesses (`2+3·gaps` up to 21 per job; `2+2·gaps` up to 28 for the summary), and neither matched the 3-gap assumption. Now there is one rule: about 7 days of evenings per skill, for up to 3 skills (so at most 21), or 3 days when nothing is missing. The summary is the longest single job. UI: "Days to prepare, per job (Jia's estimate)" and "in roughly N days (Jia's estimate)", with the rule spelled out under "Apply now, or prepare first?" |
| Evidence levels (listed ≈ 0.35–0.42, used ≈ 0.55–0.6, GitHub 0.72, checkpoint 0.82) | chance.py:49 | Modelling choice; the InfoTip on the radar shows it |
| "Qualified" means having 70% of a listing's skills | engine.py:6 | Modelling choice |
| Competition decays over 45 days; momentum drops after 10 applications a week | chance.py:115-117 | Modelling choice; shown only as factor points |
| "Prepare first" only when a high or critical skill is missing, the chance now is under 25%, and preparing adds 5+ points | chance.py:197 | **Fixed:** the UI copy said only "when it adds 5+ points". It now states the real rule |
| "Apply to about 3 at a time, each one tailored" | Jobs.tsx:188, Analysis.tsx:166 | Advice (signal over volume), not a statistic |
| Project "weekends" (1–3) | skills.py:102 | Marked in code as an estimate; only the v1 page shows it |
| ATS pass mark 85; keyword target 70% | resume.py:698, 705 | Already labelled on screen as "Jia's own pass mark / target" |
| Sample student's pay floor RM1,200 | v2.py:803 | A fictional student's own preference. It sits above the official floors and inside the RM500–1,600 the snapshot's listings state |
| Course build "usually 1–3 minutes" | Prepare.tsx:220 | Observed build time, not a market claim |

## 4. Wording fixed for realism
- Search heading said "Searching every board for you". Jia searches 2 to 4 named sources (Google Jobs via JSearch, Adzuna, Remotive, Arbeitnow), so it now reads "Searching live job boards for you".
- The Brief lead promised "your real chances". It now says Jia will "estimate your chances, showing how each number is worked out".
- Chance numbers, averages and lifts are now whole numbers everywhere (dials, KPIs, the Prepare rise, the agent context).

## 5. Personalisation added
- First name from the CV in "Is this you, Aina?", "N jobs, scored for Aina" and "Where you stand, Aina". The name is dropped when Jia doesn't know it.
- The project-brief prompt (`prep._student`) now passes the student's degree, university, city and existing CV projects. The plan can then pick local data and avoid repeating a project they've already built. This adds about 40 tokens.
- The Ask Jia [SESSION] note (`agui._context`) now carries the market facts. The chat can then answer "what do interns get paid here?" or "what's most in demand?" from the listings, not from the model's memory.

## Claims we could not source (they stay labelled as estimates)
The callback-chance curve and weights, days to prepare, evidence levels, the 70% "qualified" threshold, the competition and momentum decay, the project effort in weekends, the ATS pass mark and the keyword target.
