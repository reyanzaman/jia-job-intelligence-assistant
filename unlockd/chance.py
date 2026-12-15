"""Chance of success for one application, computed in code (no AI) so every number can be explained.

Bands follow career-ops (1-5: Strong apply 4.5+, Apply 4.0+, Maybe 3.0+, Skip below 3.0); hard stops force Skip.
Unlike career-ops' holistic model score, this is a weighted sum, so the same inputs always give the same answer.
"""
import math
import re
import time

CEILING = 0.75  # asymptote: even a perfect, uncontested application is never a sure thing
# "competition" reads the listing itself (age, apply route, remote, intern title, stated openings), so the chance ranking
# is not just the skill-fit ranking: fit is one input, how crowded the listing is another.
WEIGHTS = {"skills": 24, "evidence": 10, "experience": 13, "education": 6, "eligibility": 10,
           "materials": 10, "interview": 7, "competition": 16, "momentum": 4}
LABELS = {"skills": "Skill match", "evidence": "Proof of skills", "experience": "Experience level",
          "education": "Education", "eligibility": "Location & work rights", "materials": "CV & cover letter",
          "interview": "Interview readiness", "competition": "Competition & openings", "momentum": "Search momentum"}
FIT_WEIGHTS = {"skills": 50, "evidence": 20, "experience": 20, "education": 10}  # skill fit: the student vs the requirements only

_YEARS = re.compile(r"(\d+)\s*\+?\s*(?:-\s*\d+\s*)?(?:years?|yrs?)(?:\s+of)?\s+(?:\w+\s+){0,3}experience", re.I)
_SENIOR = re.compile(r"\b(senior|lead|principal|staff|manager|head of)\b", re.I)
_JUNIOR = re.compile(r"\b(intern|internship|graduate|trainee|junior|entry[- ]level|fresh grad)\w*", re.I)
_DEGREE = re.compile(r"\b(bachelor|degree|diploma|master|phd|undergraduate|bsc|ba|beng)\b", re.I)
_NO_SPONSOR = re.compile(r"(no|not|unable to|cannot|can't)\s+(provide\s+|offer\s+)?(visa\s+)?sponsor|"
                         r"must (have|hold) (the )?(right|authori[sz]ation|eligibility) to work|"
                         r"(citizens?|permanent residents?|PR) only|only (malaysian|singaporean|us) citizens", re.I)
_SPONSOR = re.compile(r"visa sponsorship (is )?(available|provided|offered)|will sponsor|sponsorship available", re.I)
_CRITICAL = re.compile(r"(must|required|requirement|essential|mandatory|minimum|you have|proficien)", re.I)
_PREFERRED = re.compile(r"(nice to have|preferred|bonus|plus|advantage|desirable|good to have)", re.I)
_OPENINGS = re.compile(r"\b(\d{1,2}|two|three|four|five|several|multiple)\s+(?:\w+\s+){0,2}?"
                       r"(openings|positions|vacancies|interns|headcounts?|slots)\b", re.I)
# Where the listing was found (jobs.py `source` / `apply_links`). One-click boards draw the most applicants.
_EASY_BOARD = re.compile(r"linkedin|indeed|jobstreet|glassdoor", re.I)
_REPOST = re.compile(r"jobleads|jooble|trabajo|bebee|talent\.com|jora|whatjobs|adzuna", re.I)
_OWN_SITE = re.compile(r"careers|workday|greenhouse|lever|successfactors|smartrecruiters", re.I)


def requirements(job: dict) -> dict:
    """Read what a listing asks for: importance per skill, years, level, degree, work-right rules."""
    text = job.get("description") or ""
    imp = {}
    for line in re.split(r"[\n.;]", text):
        from .skills import scan  # local import keeps this module importable for the tests
        for s in scan(line):
            tier = 3 if _CRITICAL.search(line) else 1 if _PREFERRED.search(line) else 2
            imp[s] = max(imp.get(s, 0), tier)
    for s in job.get("skills", set()):
        imp.setdefault(s, 2)
    years = [int(m.group(1)) for m in _YEARS.finditer(text) if int(m.group(1)) < 20]
    title = job.get("title", "")
    return {"importance": imp, "years": min(years) if years else 0,
            "senior": bool(_SENIOR.search(title)), "junior": bool(_JUNIOR.search(title + " " + text[:300])),
            "degree": bool(_DEGREE.search(text)), "no_sponsor": bool(_NO_SPONSOR.search(text)),
            "sponsor": bool(_SPONSOR.search(text))}


# How strongly a piece of evidence shows a skill (0..1). Only real, checkable use gets near a job's bar.
EVIDENCE = [(("jia course checkpoint",), 0.82, "Passed a JIA checkpoint quiz"),
            (("published project", "github repo", "jia course + published"), 0.72, "Public GitHub project"),
            (("experience:", "project:", "portfolio"), 0.6, "Used in a role or project")]


def evidence_level(e: str) -> tuple[float, str]:
    """Evidence line -> (level, plain-English basis). CV lines that merely list a skill count as 'listed'."""
    t = str(e or "").strip().lower()
    for starts, lvl, why in EVIDENCE:
        if t.startswith(starts):
            return lvl, why
    if t.startswith(("cv:", "linkedin", "profile:")):
        body = t.split(":", 1)[1].strip()
        words, commas = len(body.split()), body.count(",")
        listed = body.startswith("listed in skills") or words <= 4 or (commas >= 2 and words <= 2 * (commas + 1))
        return (0.42, "Listed on your CV") if listed else (0.55, "Described on your CV")
    return 0.35, "You listed it"


def skill_level(e: str | None, months: float = 0) -> float:
    """The radar's 'You' value: evidence level plus a small bump for experience (at most +0.1 at 24+ months)."""
    if not e:
        return 0.0
    return round(min(0.95, evidence_level(e)[0] + min(0.1, max(0.0, months) / 240)), 2)


def overqualified(user: dict, req: dict) -> bool:
    """Strict: far more experience than the role asks for AND every high-importance skill shown in real use."""
    months = float(user.get("months_experience") or 0)
    high = [s for s, w in req["importance"].items() if w >= 2]
    if req["senior"] or not high or not all(s in user["skills"] and evidence_level(user["skills"][s])[0] >= 0.55 for s in high):
        return False
    if req["junior"]:
        return months >= 36  # 3+ years of work for an intern / graduate role
    if req["years"]:
        return months >= max(36, 3 * 12 * req["years"])
    return months >= 60


def _age_days(posted: str) -> float | None:
    try:
        return (time.time() - time.mktime(time.strptime(posted[:10], "%Y-%m-%d"))) / 86400
    except (ValueError, TypeError):
        return None


def odds(job: dict, req: dict) -> tuple[float, list[dict]]:
    """How crowded this listing is likely to be, from what the listing itself states (0..1, higher = fewer rivals).
    Only signals present in the data count; with none, 0.5. Each comes with the reason shown on the card."""
    sig = []
    age = _age_days(job.get("posted", ""))
    if age is not None:
        d = max(0, round(age))
        sig.append((max(0.1, 1 - age / 45), f"Posted {d} day{'s' if d != 1 else ''} ago" + (": fewer applicants yet" if d <= 14 else ": likely many applicants already")))
    if job.get("remote"):
        sig.append((0.35, "Remote: open to applicants from anywhere"))
    links = job.get("apply_links") or []
    if isinstance(links, str):
        try:
            import json
            links = json.loads(links)
        except ValueError:
            links = []
    src = str(job.get("source") or "")
    pub = src[src.find("(") + 1:-1] if src.endswith(")") else src
    if job.get("apply_email"):
        sig.append((0.85, "Apply by email straight to the employer"))
    elif any(isinstance(x, dict) and x.get("direct") for x in links) or _OWN_SITE.search(pub):
        sig.append((0.75, "Apply on the employer's own site"))
    elif _EASY_BOARD.search(pub):
        sig.append((0.4, f"On {pub}: one-click apply draws many applicants"))
    elif _REPOST.search(pub):
        sig.append((0.5, f"Reposted by {pub}: widely seen"))
    if req["junior"]:
        sig.append((0.85, "Aimed at interns or graduates: you compete with students"))
    elif not req["senior"]:
        sig.append((0.45, "Not an internship title: experienced applicants compete too"))
    m = _OPENINGS.search(job.get("description") or "")
    if m and m.group(1).lower() not in ("0", "1"):
        sig.append((0.9, f"Listing mentions {m.group(0).strip()}"))
    if not sig:
        return 0.5, []
    return sum(s for s, _ in sig) / len(sig), [{"text": t, "good": s >= 0.6} for s, t in sig]


def factors(user: dict, job: dict, req: dict | None = None) -> dict:
    """Each factor in 0..1. `user` keys: skills {skill: evidence}, months_experience, has_degree, work_rights [countries],
    country_of_job, distance_ok, ats (0-100), letter (bool), interview (0-100 or None), applied_this_week (int)."""
    req = req or requirements(job)
    have, imp = set(user["skills"]), req["importance"]
    total = sum(imp.values()) or 1
    f = {"skills": sum(w for s, w in imp.items() if s in have) / total}
    matched = [s for s in imp if s in have]
    proven = [s for s in matched if not str(user["skills"][s]).lower().startswith(("you listed", "told"))]
    f["evidence"] = len(proven) / len(matched) if matched else 0.0
    need = req["years"] * 12 if not req["junior"] else 0
    f["experience"] = 0.2 if req["senior"] else 1.0 if not need else min(1.0, user.get("months_experience", 0) / need)
    f["education"] = 1.0 if (not req["degree"] or user.get("has_degree", True)) else 0.4
    rights = {c.lower() for c in user.get("work_rights", [])}
    country = (user.get("country_of_job") or "").lower()
    allowed = not country or country in rights or "any" in rights
    f["eligibility"] = (1.0 if allowed else 0.6 if req["sponsor"] else 0.3) * (1.0 if user.get("distance_ok", True) else 0.5)
    f["materials"] = 0.7 * user.get("ats", 60) / 100 + 0.3 * bool(user.get("letter"))
    f["interview"] = (user.get("interview") or 0) / 100
    f["competition"], odds_why = odds(job, req)
    n = user.get("applied_this_week", 0)
    f["momentum"] = 1.0 if n <= 10 else max(0.4, 1 - (n - 10) / 30)  # signal over volume
    stops = []
    if job.get("flags"):
        stops.append("Possible scam: " + "; ".join(job["flags"])[:120])
    if not allowed and req["no_sponsor"]:
        stops.append(f"Needs the right to work in {user.get('country_of_job')} and offers no sponsorship")
    if req["senior"]:
        stops.append("Senior role: far above internship level")
    return {"f": f, "stops": stops, "req": req, "odds": odds_why, "allowed": allowed}


def skill_fit(user: dict, r: dict) -> dict:
    """Skill fit (0-100): only how the student lines up with what the listing asks (skills by importance, proof,
    experience, degree). Nothing about competition, materials or location: that is chance()'s job."""
    f, req = r["f"], r["req"]
    imp, have = req["importance"], set(user["skills"])
    matched = [s for s in imp if s in have]
    why = [{"text": f"{len(matched)} of {len(imp)} asked skills" + (f", {round(100 * f['skills'])}% by importance" if imp else ""),
            "good": f["skills"] >= 0.6}]
    if matched:
        why.append({"text": f"{round(f['evidence'] * len(matched))} of {len(matched)} shown in real use, not just listed", "good": f["evidence"] >= 0.5})
    months = round(float(user.get("months_experience") or 0))
    why.append({"text": "Senior role: far above internship level" if req["senior"]
                else "No experience asked" if not (req["years"] and not req["junior"])
                else f"{months} of {req['years'] * 12} months' experience asked", "good": f["experience"] >= 0.8})
    if req["degree"]:
        why.append({"text": "Degree asked: you have one" if f["education"] == 1 else "Degree asked", "good": f["education"] == 1})
    return {"score": round(sum(w * f[k] for k, w in FIT_WEIGHTS.items())), "why": why}


def chance(user: dict, job: dict, req: dict | None = None) -> dict:
    """Weighted fit (0-100) -> estimated interview-callback chance and a career-ops band."""
    r = factors(user, job, req)
    fit = sum(WEIGHTS[k] * v for k, v in r["f"].items())
    # Logistic: a cold, weak application ~1-3%, a partial match ~5-25%, a fully matched, proven, tailored one ~45-60%.
    # Why the top end goes past 50%: the reported callback rates (ResumeGo 2019-20: 10-16% for fictitious applications
    # to big public listings; Kickresume 2024: 10-18%) are averages over generic, crowded listings. They are the
    # *middle* of this curve. A student who meets every requirement with proof, applies early to an intern-only listing
    # on the employer's own site or by email, with a tailored CV and letter, is in a far smaller pool, and small local
    # employers often interview most such applicants. Relative lifts (not guarantees) used to shape the curve:
    #  - tailored cover letter 16.4% vs 10.7% callbacks (x1.53): https://resumego.net/research/cover-letters
    #  - complete public profile 13.5% vs 7.9% (x1.7): visible proof of skills.
    # The curve flattens toward CEILING: reaching 60%+ needs every factor strong, including a listing with few rivals.
    p = CEILING / (1 + math.exp(-(fit - 87) / 7))
    if r["stops"]:
        p = min(p, 0.01)
    grade = 1 + 4 * fit / 100
    band = "Skip" if r["stops"] or grade < 3 else "Maybe" if grade < 4 else "Apply" if grade < 4.5 else "Strong apply"
    # Whole percent, floor 1: the model is a calibrated guess, so a decimal ("12.3%") would claim precision it lacks.
    pct = max(1, round(100 * p))
    sf = skill_fit(user, r)
    # chance's own "why": skill fit as one input, then what the listing says about competition, then location/work rights
    why = [{"text": f"Skill fit {sf['score']}/100", "good": sf["score"] >= 60}] + r["odds"]
    if not r["allowed"]:
        why.append({"text": f"Needs the right to work in {user.get('country_of_job')}", "good": False})
    if not user.get("distance_ok", True):
        why.append({"text": "Outside your travel radius", "good": False})
    return {"skill_fit": sf["score"], "fit_why": sf["why"], "why": why, "fit": round(fit, 1), "grade": round(grade, 1), "band": band, "chance": pct,
            "range": [max(1, round(pct * .75)), round(min(90, pct * 1.25))], "stops": r["stops"],
            "factors": [{"key": k, "label": LABELS[k], "score": round(v, 2), "weight": WEIGHTS[k],
                         "points": round(WEIGHTS[k] * v, 1)} for k, v in r["f"].items()]}


def prepared(user: dict, job: dict, req: dict | None = None) -> dict:
    """The same job after JIA's preparation: gap skills learned and proven by a published project,
    a tailored CV (ATS 90+), a checked cover letter and a practised interview."""
    req = req or requirements(job)
    skills = dict(user["skills"])
    # realistic for one 2-3 week prep cycle: the 3 most important gaps get learned and proven, the rest stay gaps
    imp = req["importance"]
    gaps = sorted((s for s in imp if s not in skills), key=lambda s: -imp[s] if isinstance(imp, dict) else 0)
    for s in gaps[:3]:
        skills[s] = "JIA course + published project"
    after = {**user, "skills": skills, "ats": max(user.get("ats", 60), 92), "letter": True,
             "interview": max(user.get("interview") or 0, 75)}
    return chance(after, job, req)


def decide(user: dict, job: dict) -> dict:
    """Both numbers, the gain, and the factors that move the most."""
    req = requirements(job)
    now, prep = chance(user, job, req), prepared(user, job, req)
    gains = sorted(({"label": a["label"], "gain": round(b["points"] - a["points"])}
                    for a, b in zip(now["factors"], prep["factors"])), key=lambda x: -x["gain"])
    gaps = sorted((s for s in req["importance"] if s not in user["skills"]), key=lambda s: -req["importance"][s])
    over = overqualified(user, req)
    drivers = [g for g in gains if g["gain"] > 0][:3]
    # A candidate is never perfect: there is always a next step (a gap, a weak factor, or proof of a top skill).
    from .skills import nice
    spoken = {"english", "mandarin", "bahasa malaysia", "cantonese", "tamil", "japanese", "korean", "french", "german"}
    weakest = sorted((s for s in req["importance"] if s in user["skills"] and s not in spoken),  # a project can't prove a language
                     key=lambda s: (evidence_level(user["skills"][s])[0], -req["importance"][s]))
    if over:
        nxt = "You look overqualified for this role. Consider applying for more senior positions."
    elif gaps:
        nxt = f"Learn {nice(gaps[0])} and prove it with a small project."
    elif weakest and evidence_level(user["skills"][weakest[0]])[0] < 0.72:
        nxt = f"Prove {nice(weakest[0])} with a public project; listing it isn't enough."
    elif drivers:
        nxt = f"Improve your {drivers[0]['label'].lower()}."
    else:
        nxt = "Practise the interview and tailor your CV to this listing."
    gain = prep["chance"] - now["chance"]
    return {"now": now, "prepared": prep, "gain": gain,
            # JIA's recommendation. Applying through JIA already tailors the CV and letter, so "prepare first" only pays
            # when a critical/high skill is missing and the student isn't already competitive (25%+ now).
            "verdict": "prepare" if (gain >= 5 and not over and now["chance"] < 25
                                     and any(req["importance"][s] >= 2 for s in gaps)) else "apply",
            "drivers": drivers, "overqualified": over, "next_step": nxt,
            "gaps": [{"skill": s, "importance": {3: "critical", 2: "high", 1: "preferred"}[req["importance"][s]]} for s in gaps],
            "prep_days": prep_days(len(gaps))}


def prep_days(gaps: int) -> int:
    """JIA's ESTIMATE (no study measures this for students): about a week of evenings to learn and prove one skill with a
    small project, for the up-to-3 gaps prepared() assumes; with no gaps, 3 days to tailor the CV and practise."""
    return 3 if not gaps else 7 * min(3, gaps)
