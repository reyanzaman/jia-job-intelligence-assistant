"""Chance of success for one application, computed in code (no AI) so every number can be explained.

Bands follow career-ops (1-5: Strong apply 4.5+, Apply 4.0+, Maybe 3.0+, Skip below 3.0); hard stops force Skip.
Unlike career-ops' holistic model score, this is a weighted sum, so the same inputs always give the same answer.
"""
import math
import re
import time

CEILING = 0.45  # hard cap on any estimated callback chance
WEIGHTS = {"skills": 30, "evidence": 12, "experience": 15, "education": 6, "eligibility": 10,
           "materials": 10, "interview": 7, "competition": 6, "momentum": 4}
LABELS = {"skills": "Skill match", "evidence": "Proof of skills", "experience": "Experience level",
          "education": "Education", "eligibility": "Location & work rights", "materials": "CV & cover letter",
          "interview": "Interview readiness", "competition": "Competition & freshness", "momentum": "Search momentum"}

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
EVIDENCE = [(("pip course checkpoint",), 0.82, "Passed a Pip checkpoint quiz"),
            (("published project", "github repo", "pip course + published"), 0.72, "Public GitHub project"),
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
    age = _age_days(job.get("posted", ""))
    f["competition"] = (0.5 if age is None else max(0.1, 1 - age / 45)) * (0.8 if job.get("remote") else 1.0)
    n = user.get("applied_this_week", 0)
    f["momentum"] = 1.0 if n <= 10 else max(0.4, 1 - (n - 10) / 30)  # signal over volume
    stops = []
    if job.get("flags"):
        stops.append("Possible scam: " + "; ".join(job["flags"])[:120])
    if not allowed and req["no_sponsor"]:
        stops.append(f"Needs the right to work in {user.get('country_of_job')} and offers no sponsorship")
    if req["senior"]:
        stops.append("Senior role: far above internship level")
    return {"f": f, "stops": stops, "req": req}


def chance(user: dict, job: dict, req: dict | None = None) -> dict:
    """Weighted fit (0-100) -> estimated interview-callback chance and a career-ops band."""
    r = factors(user, job, req)
    fit = sum(WEIGHTS[k] * v for k, v in r["f"].items())
    # Logistic: a cold, weak application ~1-3%, a partial match ~15%, a fully matched, proven, tailored one ~38%, never
    # above CEILING. Sources for the top end (relative lifts, not guarantees):
    #  - ResumeGo 2019-20, 7,287 fictitious applications: tailored cover letter 16.4% callbacks vs 10.7% none (x1.53).
    #    https://resumego.net/research/cover-letters
    #  - ResumeGo 2019, 24,570 fictitious applications: complete public profile 13.5% vs 7.9% none (x1.7): visible proof.
    #    https://fortune.com/2019/03/28/job-applicants-with-a-comprehensive-linkedin-profile-71-more-likely-to-get-interviews-study-says
    #  - Kickresume 2024 field test, 204 real applications: tailored CV 18% responses vs 10% generic (vendor study, small).
    # Stacked on a full skill match these put a prepared candidate near 35-40%; a 45% ceiling keeps it honest, since
    # internship listings get dozens to hundreds of applicants and no preparation guarantees a callback.
    p = CEILING / (1 + math.exp(-(fit - 79) / 8.5))
    if r["stops"]:
        p = min(p, 0.01)
    grade = 1 + 4 * fit / 100
    band = "Skip" if r["stops"] or grade < 3 else "Maybe" if grade < 4 else "Apply" if grade < 4.5 else "Strong apply"
    # Whole percent, floor 1: the model is a calibrated guess, so a decimal ("12.3%") would claim precision it lacks.
    pct = max(1, round(100 * p))
    return {"fit": round(fit, 1), "grade": round(grade, 1), "band": band, "chance": pct,
            "range": [max(1, round(pct * .75)), round(min(60, pct * 1.25))], "stops": r["stops"],
            "factors": [{"key": k, "label": LABELS[k], "score": round(v, 2), "weight": WEIGHTS[k],
                         "points": round(WEIGHTS[k] * v, 1)} for k, v in r["f"].items()]}


def prepared(user: dict, job: dict, req: dict | None = None) -> dict:
    """The same job after Pip's preparation: gap skills learned and proven by a published project,
    a tailored CV (ATS 90+), a checked cover letter and a practised interview."""
    req = req or requirements(job)
    skills = dict(user["skills"])
    # realistic for one 2-3 week prep cycle: the 3 most important gaps get learned and proven, the rest stay gaps
    imp = req["importance"]
    gaps = sorted((s for s in imp if s not in skills), key=lambda s: -imp[s] if isinstance(imp, dict) else 0)
    for s in gaps[:3]:
        skills[s] = "Pip course + published project"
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
            # Pip's recommendation. Applying through Pip already tailors the CV and letter, so "prepare first" only pays
            # when a critical/high skill is missing and the student isn't already competitive (25%+ now).
            "verdict": "prepare" if (gain >= 5 and not over and now["chance"] < 25
                                     and any(req["importance"][s] >= 2 for s in gaps)) else "apply",
            "drivers": drivers, "overqualified": over, "next_step": nxt,
            "gaps": [{"skill": s, "importance": {3: "critical", 2: "high", 1: "preferred"}[req["importance"][s]]} for s in gaps],
            "prep_days": prep_days(len(gaps))}


def prep_days(gaps: int) -> int:
    """Pip's ESTIMATE (no study measures this for students): about a week of evenings to learn and prove one skill with a
    small project, for the up-to-3 gaps prepared() assumes; with no gaps, 3 days to tailor the CV and practise."""
    return 3 if not gaps else 7 * min(3, gaps)
