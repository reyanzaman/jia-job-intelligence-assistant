"""JIA v2 core: brief -> global search -> pick -> analysis -> apply-now-or-prepare plan.

The session keeps v1's shape (agent.SESSIONS) and adds S["v2"]; every screen renders GET /api/v2/state.
Routes for later stages (course, projects, resume, apply) live in prep.py and share the helpers here.
"""
import hashlib
import json
import os
import re
import sys
import threading
import time
from pathlib import Path

import httpx
from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel

from . import agent, llm
from . import jobs as jobsdb
from .chance import chance, decide, evidence_level, prep_days, requirements, skill_level
from .engine import market, matches, qualified, unlocks
from .skills import PROJECTS, SKILLS, canon, km, locate, nice, scan

router = APIRouter()
_lock = threading.Lock()  # ponytail: one lock for all v2 session writes; per-session locks if many users at once


# ---------------------------------------------------------------- session helpers (also used by prep.py)
def session(sid: str, passcode: str | None) -> dict:
    from .server import _session  # the existing passcode + session check
    S = _session(sid, passcode)
    S.setdefault("v2", {"stage": "brief", "busy": False, "jobs": [], "selected": [], "analysis": None, "plan": {},
                        "course": {"status": "idle", "progress": 0, "checkpoints": {}}, "projects": [], "resume": None,
                        "applications": {}, "interview": {}, "prefs": {}})
    return S


def busy(S: dict, on: bool) -> None:
    """Count running jobs, so one job finishing never clears "busy" while another (e.g. the interactive class) still runs."""
    n = max(0, S["v2"].get("jobs_running", 0) + (1 if on else -1))
    S["v2"]["jobs_running"], S["v2"]["busy"] = n, n > 0


class _Step(dict):
    """A visible step that stamps its finish time (t1) when its state leaves 'running', for the activity log."""
    def __setitem__(self, k, val):
        super().__setitem__(k, val)
        if k == "state" and val != "running" and "t1" not in self:
            super().__setitem__("t1", time.time())

    def update(self, *a, **kw):
        super().update(*a, **kw)
        if self.get("state") != "running" and "t1" not in self:
            super().__setitem__("t1", time.time())


def step(S: dict, tool: str, label: str) -> dict:
    """Same shape as agent.step, plus a start time and a place in the session's activity log (S["log"]),
    which outlives the S["live"] resets."""
    e = _Step(tool=tool, label=label, state="running", summary="", blocked=False, error=None, t0=time.time(),
              _tid=threading.get_ident())
    S["live"].append(e)
    S.setdefault("log", []).append(e)
    return e


def note(S: dict, tool: str, label: str, summary: str, t0: float) -> None:
    """A finished code step for the activity log only (not shown in the stage's own step list)."""
    S.setdefault("log", []).append(_Step(tool=tool, label=label, state="done", summary=summary, blocked=False,
                                         error=None, t0=t0, t1=time.time()))


# Every AI call shows in the activity log: inside a running step of the same thread it counts towards that step,
# otherwise it becomes its own step, labelled from the function that made it. Behaviour of llm.chat is unchanged.
AI_LABELS = {"prep.quiz": "Writing a checkpoint quiz", "prep.checkpoint": "Marking your checkpoint answers",
             "prep.fill_brief": "Writing the project brief", "apply.prepare_one": "Writing why you fit the job",
             "classroom._builtin": "Writing the classroom slides", "classroom.debate": "Counsellor feedback on your debate",
             "arena._rival_answers": "Writing the other candidates' answers", "arena.start": "Setting up the interview panel",
             "arena._challenge": "Interviewer follow-up question", "arena.assess": "The interviewer weighs your answer", "arena.ask": "The panel answers your question",
             "arena.reply": "Interviewer reply", "arena._judge": "Judging the interview",
             "agent._one_pack": "Writing the cover letter and email", "agent.turn": "Thinking about your message",
             "agent.run_mission": "Summing up the mission", "cv.extract_profile": "Structuring your CV",
             "cv.tailor": "Tailoring the CV wording"}


def _ai_label() -> str:
    f = sys._getframe(2)
    while f:
        key = f"{f.f_globals.get('__name__', '').rsplit('.', 1)[-1]}.{f.f_code.co_qualname.split('.')[0]}"
        if key in AI_LABELS:
            return AI_LABELS[key]
        f = f.f_back
    return "Writing with AI"


def _traced(fn):
    def chat(*a, **kw):
        S = agent.SESSIONS.get(kw.get("session", a[1] if len(a) > 1 else "-"))
        if not S:
            return fn(*a, **kw)
        tid, log = threading.get_ident(), S.setdefault("log", [])
        e = next((x for x in reversed(log) if x.get("_tid") == tid and x.get("state") == "running"
                  and time.time() - x["t0"] < 180), None)  # worker threads are reused: ignore a step left running long ago
        own = e is None
        if own:
            e = _Step(tool="ai", label=_ai_label(), state="running", summary="", blocked=False, error=None,
                      t0=time.time(), _tid=tid)
            log.append(e)
        e["ai_calls"] = e.get("ai_calls", 0) + 1
        try:
            out = fn(*a, **kw)
        except Exception as ex:
            if own:
                e.update(state="error", summary=f"The AI call failed ({type(ex).__name__})")
            raise
        if own:
            e.update(state="done", summary=f"{llm.MODEL}")
        return out
    chat.traced = True
    return chat


if not getattr(llm.chat, "traced", False):  # ponytail: wraps the module attribute; callers use llm.chat(...)
    llm.chat = _traced(llm.chat)


def background(S: dict, fn, *args) -> None:
    """Run fn in a thread with the busy flag set; errors become a visible step instead of a crash."""
    def run():
        try:
            fn(S, *args)
        except Exception as e:  # never leave the page spinning
            print("[v2]", fn.__name__, "failed:", type(e).__name__, e, flush=True)
            agent.step(S, "error").update(label="Something went wrong", state="error", summary=f"{type(e).__name__}: {str(e)[:140]}")
        finally:
            busy(S, False)
    busy(S, True)  # before the thread starts, so the first response already says busy
    threading.Thread(target=run, daemon=True).start()


def user_view(S: dict, job: dict | None = None) -> dict:
    """What chance.py needs about the user, for one job."""
    v, p = S["v2"], S["profile"]
    pr = v["prefs"]
    cv = p.get("cv") or {}
    months = pr.get("months_experience")
    if months in (None, ""):
        months = 3 * len(cv.get("experience", []))  # ponytail: ~3 months per CV role; the brief lets the user type the real number
    out = {"skills": p["skills"], "months_experience": float(months or 0), "has_degree": pr.get("has_degree", True),
           "work_rights": pr.get("work_rights") or [], "ats": (S.get("original_xray") or {}).get("ats_score", 60),
           "applied_this_week": sum(a.get("status") == "submitted" for a in v["applications"].values())}
    if job:
        out["country_of_job"] = "" if job.get("remote") else job.get("country", "")
        out["distance_ok"] = job.get("distance_km") is None or job.get("remote") or v["prefs"].get("anywhere") \
            or job["distance_km"] <= float(pr.get("radius_km") or 9999)
        app = v["applications"].get(job["id"]) or {}
        out["letter"] = bool(app.get("cover_letter"))
        out["interview"] = (v["interview"].get(job["id"]) or {}).get("readiness")
        if (v.get("resume") or {}).get("meta", {}).get("ats"):
            out["ats"] = v["resume"]["meta"]["ats"]
    return out


def _email_apply(j: dict) -> str:
    from .apply import email_apply  # apply imports this module
    return email_apply(j)


def card(S: dict, j: dict) -> dict:
    """A job as the UI shows it, with its current chance."""
    c = chance(user_view(S, j), j)
    b = agent._job_brief({**j, "fit": round(len(set(S["profile"]["skills"]) & j["skills"]) / max(1, len(j["skills"])), 2),
                          "have": sorted(set(S["profile"]["skills"]) & j["skills"]), "missing": sorted(j["skills"] - set(S["profile"]["skills"]))})
    return {**b, "country": j.get("country", ""), "lat": j.get("lat"), "lon": j.get("lon"), "chance": c["chance"],
            "band": c["band"], "grade": c["grade"], "stops": c["stops"],
            "skill_fit": c["skill_fit"], "fit_why": c["fit_why"], "chance_why": c["why"],  # two different sorts, each explained
            "apply_kind": "email" if _email_apply(j) else "form" if b["url"] else "external"}


def rescore(S: dict) -> None:
    """Recompute every chance after the profile changed (new skill proven, CV improved, interview practised)."""
    v = S["v2"]
    for i, c in enumerate(v["jobs"]):
        j = jobsdb.get(c["id"])
        if j:
            v["jobs"][i] = card(S, {**j, "distance_km": c.get("distance_km"), "country": c.get("country") or j.get("country", "")})
    if v["selected"]:
        analyse(S, v["selected"])


def state(S: dict) -> dict:
    v, p = S["v2"], S["profile"]
    pr = v["prefs"]
    cv = p.get("cv") or {}
    prof = {**{k: pr.get(k) for k in ("location", "radius_km", "remote_ok", "anywhere", "countries", "work_rights", "roles",
                                      "job_type", "salary_min", "start_date", "months_experience", "has_degree")},
            "name": _natural(cv.get("name", "")), "email": cv.get("email", ""), "phone": cv.get("phone", ""), "links": pr.get("links", {}),
            "skills": [{"key": k, "skill": nice(k), "evidence": e} for k, e in sorted(p["skills"].items())]}
    if v["stage"] == "projects" and v["projects"]:
        _unlock_all(S)
    return {**{k: v[k] for k in ("stage", "busy", "jobs", "selected", "analysis", "plan", "course", "projects", "resume",
                                 "applications", "interview")}, "market": v.get("market"),
            "steps": S["live"], "profile": prof, "spend_usd": round(llm.spent(S["id"]), 4), "model": llm.MODEL,
            "fresh": S.get("fresh_v2", {}), "arena": v.get("arena"), "queue": v.get("queue") or [], "batch": batch(v),
            "cv_check": _cv_check(v.get("resume"))}


def _cv_check(r: dict | None) -> dict | None:
    """{errors, warnings, issues} for the CV (resume.check, code only); errors block export. None before the CV exists."""
    from .resume import cv_check  # resume imports this module, so import late
    return cv_check(r)


def _unlock_all(S: dict) -> None:
    """Attach the Unlock numbers to each project (on the Projects stage only). A finished project keeps the numbers
    from before it was built, so the screen can still say what it opened up."""
    for p in S["v2"]["projects"]:
        key = str(hash((tuple(sorted(S["profile"]["skills"].items())), tuple(S["v2"]["selected"]), len(S["v2"].get("pool") or ()),
                        tuple(p.get("for_jobs") or ()), p.get("template"))))  # the page polls: recompute only when an input changed
        if p.get("unlock") and (p.get("status") in ("published", "done") or p["unlock"].get("key") == key):
            continue
        try:
            u = unlock_for(S, p)
        except Exception as ex:  # never break the page over the extra numbers
            print("[v2] unlock failed:", type(ex).__name__, ex, flush=True)
            continue
        old = p.get("unlock") or {}
        if (old.get("now"), old.get("after"), old.get("total")) != (u["now"], u["after"], u["total"]):
            note(S, "unlock", "Running the Unlock engine", f"{p['title'][:60]}: {u['now']} → {u['after']} of {u['total']} "
                 f"listings (+{u['gained']})", u.pop("_t0"))
        u.pop("_t0", None)
        p["unlock"] = {**u, "key": key}


def unlock_for(S: dict, p: dict) -> dict:
    """The Unlock engine for one project, in code over the listings this student's search found:
    how many they qualify for now and after it, and which listings it opens."""
    t0, v, have = time.time(), S["v2"], S["profile"]["skills"]
    t = next((x for x in PROJECTS if x["id"] == p.get("template")), None)
    teach = set(t["skills"]) if t else {canon(s) or s.lower() for s in p["skills"]}
    pool = v.get("pool") or [{**{k: c.get(k, "") for k in ("id", "title", "company", "logo")},
                              "skills": sorted((jobsdb.get(c["id"]) or {}).get("skills", ()))} for c in v["jobs"]]  # older sessions
    pool = [{**j, "skills": set(j["skills"])} for j in pool if j["skills"]]
    mine = set(have)
    new = teach - mine
    now = sum(qualified(mine, j["skills"]) for j in pool)
    chosen = set(p.get("for_jobs") or v["selected"])
    won = sorted(unlocks(mine, new, pool), key=lambda j: j["id"] not in chosen)  # the student's own picks first
    examples, seen = [], set()
    for j in won:
        if j["company"].lower() not in seen:
            seen.add(j["company"].lower())
            examples.append({"id": j["id"], "title": j["title"], "company": j["company"], "logo": j.get("logo", ""),
                             "chosen": j["id"] in chosen})
    proof = {s: f"Published project: {p['title']}" for s in teach if evidence_level(have.get(s, ""))[0] < 0.72}  # stronger proof stays
    return {"total": len(pool), "now": now, "after": now + len(won), "gained": len(won),
            "pct": round(100 * len(won) / now) if now else None, "new_skills": [nice(s) for s in sorted(new)],
            "proves": [nice(s) for s in sorted(proof.keys() & mine)], "examples": examples[:8], "lift": [], "_t0": t0}  # lift: the owner removed the callback-chance panel


def _natural(name: str) -> str:
    """'AINA RAHMAN' (as many CVs print it) -> 'Aina Rahman'; names already in mixed case are left alone."""
    return name.title() if name.isupper() else name


# ---------------------------------------------------------------- brief
def _github(S: dict, who: str) -> str:
    """A GitHub username or repo link -> skills found in the user's public repos."""
    if re.match(r"https?://github\.com/[\w.-]+/[\w.-]+", who):
        r = agent.t_review_repo(S, url=who)
        return r.get("error") or f"Found {', '.join(r['skills_found'][:8]) or 'no known skills'}"
    user = re.sub(r"^https?://github\.com/|/$", "", who.strip()).split("/")[0]
    if not re.fullmatch(r"[\w-]{1,39}", user):
        return "That doesn't look like a GitHub username"
    rs = httpx.get(f"https://api.github.com/users/{user}/repos", params={"sort": "pushed", "per_page": 30},
                   headers=jobsdb.UA, timeout=20)
    if rs.status_code != 200:
        return f"Couldn't open github.com/{user} (HTTP {rs.status_code})"
    found = {}
    for repo in rs.json():
        if repo.get("fork"):
            continue
        text = " ".join(filter(None, [repo.get("name", "").replace("-", " "), repo.get("description") or "",
                                      repo.get("language") or "", " ".join(repo.get("topics") or [])]))
        for s in scan(text):
            found.setdefault(s, f"GitHub repo {user}/{repo['name']}")
    for s, e in found.items():
        S["profile"]["skills"].setdefault(s, e)
    S["v2"]["prefs"].setdefault("links", {})["github"] = f"https://github.com/{user}"
    return f"{len(rs.json())} public repos; skills: {', '.join(nice(s) for s in sorted(found)) or 'none recognised'}"


def _portfolio(S: dict, url: str) -> str:
    j = jobsdb.fetch_url(url)  # SSRF-checked fetch from v1
    found = scan(j["description"])
    for s in found:
        S["profile"]["skills"].setdefault(s, f"Portfolio {httpx.URL(url).host}")
    return f"Skills: {', '.join(nice(s) for s in sorted(found)) or 'none recognised'}"


_GH = re.compile(r"(?:https?://(?:www\.)?github\.com/)?[A-Za-z\d](?:[A-Za-z\d-]{0,38})(?:/[\w.-]{1,100})?/?")
_MONTH = re.compile(r"\d{4}-(0[1-9]|1[0-2])")


def _check_brief(pr: dict, github: str, portfolio: str, skills: str, experience: str, has_file: bool) -> None:
    """Server-side mirror of the brief form's checks: a friendly 400 instead of odd data further on."""
    def bad(msg: str):
        raise HTTPException(400, msg)
    if not isinstance(pr.get("roles", []), list) or len(pr.get("roles") or []) > 4:
        bad("Choose up to 4 roles.")
    if pr.get("job_type", "internship") not in ("internship", "full-time", "part-time", "any"):
        bad("Pick a job type from the list.")
    for k, lo, hi, label in (("months_experience", 0, 600, "Months of experience must be between 0 and 600."),
                             ("salary_min", 0, 10_000_000, "Salary floor can't be negative."),
                             ("radius_km", 1, 500, "Radius must be between 1 and 500 km.")):
        val = pr.get(k)
        if val in (None, ""):
            continue
        if isinstance(val, bool) or not isinstance(val, (int, float)) or not lo <= val <= hi:
            bad(label)
    sd = str(pr.get("start_date") or "")
    if sd and sd != "flexible" and not _MONTH.fullmatch(sd):
        bad("Start date should be a month and year.")
    cs = pr.get("countries") or []
    if not isinstance(cs, list) or len(cs) > 6 or any(not isinstance(c, str) or c.lower() not in jobsdb.COUNTRY_CODE for c in cs):
        bad("Countries to search must come from the list (up to 6).")
    wr = pr.get("work_rights") or []
    if not isinstance(wr, list) or len(wr) > 12 or any(not isinstance(c, str) or not re.fullmatch(r"[A-Za-z .'-]{2,60}", c) for c in wr):
        bad("Right-to-work countries must come from the list (up to 12).")
    if github.strip() and (len(github) > 200 or not _GH.fullmatch(github.strip())):
        bad("GitHub should be a username (like octocat) or a github.com link.")
    if portfolio.strip() and (len(portfolio) > 300 or not re.fullmatch(r"https?://[^\s/$.?#][^\s]*\.[^\s]+", portfolio.strip())):
        bad("Portfolio should be a full link starting with https://")
    if len(skills) > 1000:
        bad("Typed skills are too long (1,000 characters max).")
    if len(experience) > 4000:
        bad("Typed experience is too long (4,000 characters max).")
    if not (has_file or skills.strip() or experience.strip() or github.strip()):
        bad("Add a CV, or type your skills or experience, so JIA knows what you can do.")


_SPAN = re.compile(r"(\d+(?:\.\d+)?)\s*(months?|mos?|years?|yrs?)\b", re.I)


def _experience(S: dict, text: str) -> str:
    """Plain-text experience -> skills (found in code, with the line as evidence), CV entries and, if not given, months."""
    p, pr = S["profile"], S["v2"]["prefs"]
    lines = [re.sub(r"^[\s\-*\u2022]+", "", ln).strip()[:300] for ln in text.splitlines() if ln.strip()][:20]
    found = set()
    for ln in lines:
        for s in scan(ln):
            found.add(s)
            cur = p["skills"].get(s)
            if not cur or evidence_level(cur)[0] < 0.6:  # never downgrade stronger proof (GitHub, checkpoint)
                p["skills"][s] = f"Experience: {ln[:140]}"
    cv = p.get("cv") or {}
    cv["experience"] = [x for x in cv.get("experience", []) if not x.get("typed")] + [
        {"title": ln[:160], "org": "", "dates": "", "bullets": [], "typed": True} for ln in lines]
    p["cv"] = cv
    months = sum(float(n) * (12 if u.lower().startswith(("y",)) else 1) for n, u in _SPAN.findall(text))
    if pr.get("months_experience") in (None, "") and months:
        pr["months_experience"] = min(600, round(months))
    return (f"{len(lines)} line{'s' if len(lines) != 1 else ''}; skills: {', '.join(nice(s) for s in sorted(found)) or 'none recognised'}"
            + (f"; about {round(months)} months" if months else ""))


PREF_KEYS = {"location", "radius_km", "remote_ok", "anywhere", "countries", "work_rights", "roles", "job_type",
             "salary_min", "start_date", "months_experience", "has_degree", "needs_sponsorship", "links", "name", "email", "phone", "education"}


@router.post("/api/v2/brief/prefill")
def brief_prefill(id: str = Form(...), cv: UploadFile = File(...), x_passcode: str | None = Header(None)):
    """What the brief form can fill from a CV the moment it is dropped in: skills, experience, links, city and months of
    experience. The AI only reads what the CV says (cv.extract_profile, cached, so submitting the brief doesn't pay
    again); the months are counted in code from the CV's dates. Nothing is stored in the profile until the brief is sent."""
    from .cv import extract_profile, months_between, read_text
    from .server import _save_upload
    S = session(id, x_passcode)
    path = _save_upload(S, cv, "prefill")
    try:
        text, _ = read_text(path)
    except Exception:  # noqa: BLE001  unreadable file: the form just isn't filled
        raise HTTPException(400, "JIA couldn't read text from this file. Fill the form in yourself.")
    finally:
        path.unlink(missing_ok=True)
    if len(text.strip()) < 40:
        raise HTTPException(400, "Almost no text could be read from this file. Fill the form in yourself.")
    prof = extract_profile(text, S["id"])
    c = prof["cv"]
    known = set(prof["evidence"])
    other = [str(x).strip() for x in c.get("other_skills") or [] if str(x).strip()
             and not all(canon(p) in known for p in re.split(r"\s*[/,&+]\s*|\s+and\s+", str(x)) if p.strip())]  # "HTML / CSS" when both are in
    skills = list(dict.fromkeys([nice(k) for k in sorted(known)] + other))
    s_ = lambda x: str(x or "").strip()  # noqa: E731
    lines = [f"{', '.join(x for x in (s_(e.get('title')), s_(e.get('org'))) if x)}"
             + (f" ({s_(e.get('dates'))})" if s_(e.get("dates")) else "")
             + (f": {'; '.join(s_(b) for b in e.get('bullets') or [] if s_(b))}" if e.get("bullets") else "")
             for e in c.get("experience") or [] if isinstance(e, dict) and (s_(e.get("title")) or s_(e.get("org")))]
    lines += [f"Project: {s_(pj.get('name'))}" + (f": {'; '.join(s_(b) for b in pj.get('bullets') or [] if s_(b))}" if pj.get("bullets") else "")
              for pj in c.get("projects") or [] if isinstance(pj, dict) and s_(pj.get("name"))]
    exp, used = "", 0
    for ln in lines:  # whole lines only, within the form's 4,000-character limit
        if used + len(ln) + 1 > 3900:
            break
        exp += ln + "\n"
        used += len(ln) + 1
    t = time.localtime()
    spans = [months_between(s_(e.get("dates")), (t.tm_year, t.tm_mon)) for e in c.get("experience") or [] if isinstance(e, dict)]
    links = [s_(x) for x in c.get("links") or [] if s_(x)]
    gh = next((x for x in links if "github.com" in x.lower()), "")
    gh = re.sub(r"^(?:https?://)?(?:www\.)?github\.com/", "https://github.com/", gh) if gh else ""
    site = next((x for x in links if not re.search(r"github\.com|linkedin\.com|@", x, re.I)), "")
    site = site if not site or site.startswith("http") else f"https://{site}"
    return {"skills": ", ".join(skills)[:1000].rsplit(",", 1)[0] if len(", ".join(skills)) > 1000 else ", ".join(skills),
            "experience": exp.strip(), "github": gh if gh and _GH.fullmatch(gh) else "",
            "portfolio": site if re.fullmatch(r"https?://[^\s/$.?#][^\s]*\.[^\s]+", site) else "",
            "city": s_(c.get("location"))[:120],
            "months": min(600, sum(x for x in spans if x)) if any(spans) else None,
            "name": s_(c.get("name"))[:80]}


@router.post("/api/v2/brief")
def brief(id: str = Form(...), prefs: str = Form("{}"), github: str = Form(""), portfolio: str = Form(""),
          skills: str = Form(""), experience: str = Form(""), cv: UploadFile | None = File(None), linkedin: UploadFile | None = File(None),
          extra: UploadFile | None = File(None), x_passcode: str | None = Header(None)):
    from .server import _save_upload
    S = session(id, x_passcode)
    try:
        pr = {k: v for k, v in json.loads(prefs or "{}").items() if k in PREF_KEYS}
    except ValueError:
        raise HTTPException(400, "Bad preferences")
    _check_brief(pr, github, portfolio, skills, experience, any(f and f.filename for f in (cv, linkedin, extra)))
    loc = pr.get("location") or {}
    if isinstance(loc, str):
        loc = {"label": loc}
    if not pr.get("anywhere") and not (loc.get("lat") or loc.get("label")):
        raise HTTPException(400, "Tell JIA where you are, or choose 'Anywhere'")
    if loc.get("label") and not loc.get("lat"):
        g = jobsdb.geocode(loc["label"]) or {}
        here = locate(loc["label"])
        loc.update(lat=g.get("lat") or (here and here[0]), lon=g.get("lon") or (here and here[1]),
                   country=g.get("country") or loc.get("country", ""))
    pr["location"] = loc
    pr["countries"] = [c for c in (pr.get("countries") or [loc.get("country") or "Malaysia"]) if c][:6]
    pr["roles"] = [r.strip()[:80] for r in (pr.get("roles") or []) if r.strip()][:4]
    S["live"] = []
    v = S["v2"]
    v["prefs"].update(pr)
    p = S["profile"]
    p.update(location=loc.get("label") or "Anywhere", radius_km=float(pr.get("radius_km") or 50),
             remote_ok=bool(pr.get("remote_ok", True)), start_date=str(pr.get("start_date") or "flexible"),
             work_status=", ".join(pr.get("work_rights") or []) or "Not stated", confirmed=False,
             target_role=", ".join(pr["roles"]))
    # "Edit brief" sends the same files and text again: anything already read is not read (or paid for) twice.
    seen = v.setdefault("read", {})
    for f, kind in ((cv, "CV"), (linkedin, "LinkedIn profile"), (extra, "profile")):
        if f and f.filename:
            digest = hashlib.sha1(f.file.read()).hexdigest()
            f.file.seek(0)
            if kind == "CV":  # the fictional sample student's own CV: its classroom may come from the cache (classroom.build_modules)
                v["sample"] = bool(S.get("sample_pdf")) and digest == hashlib.sha1(S["sample_pdf"]).hexdigest()
            if seen.get(kind) == digest:
                continue
            seen[kind] = digest
            e = step(S, "read_cv", f"Reading your {kind}")
            try:
                note = agent.add_cv(S, _save_upload(S, f, kind.split()[0].lower()), kind)
                e.update(state="done", summary=note.split(", read via ")[-1].split(".")[0] if "read via" in note else "Read")
            except HTTPException:
                raise
            except Exception as ex:
                e.update(state="error", summary="Couldn't read this file", error=str(ex)[:120])
    typed = [{"skill": s.strip(), "evidence": "you listed it"} for s in skills.split(",") if s.strip()]
    agent.t_update_profile(S, skills=typed)
    if not p["cv"]:
        agent.manual_cv(S, pr.get("name", ""), pr.get("email", ""), pr.get("phone", ""), pr.get("education", ""))
    if experience.strip() and seen.get("experience") != experience.strip():
        seen["experience"] = experience.strip()
        e = step(S, "experience", "Reading the experience you typed")
        e.update(state="done", summary=_experience(S, experience))
    for val, fn, tool, label in ((github, _github, "review_repo", "Reading your GitHub"),
                                 (portfolio, _portfolio, "portfolio", "Reading your portfolio")):
        if val.strip() and seen.get(tool) != val.strip():
            seen[tool] = val.strip()
            e = step(S, tool, label)
            try:
                e.update(state="done", summary=fn(S, val.strip()))
            except Exception as ex:
                e.update(state="error", summary=f"Couldn't read it ({type(ex).__name__})")
            if tool == "portfolio":
                v["prefs"].setdefault("links", {})["portfolio"] = val.strip()
    e = step(S, "match", "Matching your skills")
    if not p["skills"]:
        e.update(state="error", summary="No skills recognised")
        raise HTTPException(400, "JIA couldn't find any skills. Add a CV, or type a few skills or some experience.")
    e.update(state="done", summary=f"{len(p['skills'])} skills: {', '.join(nice(k) for k in sorted(p['skills'])[:6])}"
                                   f"{'…' if len(p['skills']) > 6 else ''}")
    e = step(S, "profile", "Building your profile")
    if not pr["roles"]:
        picked = agent.pick_role(S) if loc.get("label") else {"role": ""}
        pr["roles"] = v["prefs"]["roles"] = [picked["role"] or "Software / Backend"]
        p["target_role"] = pr["roles"][0]
    e.update(state="done", summary=f"Looking for {', '.join(pr['roles'])}")
    v["stage"] = "brief"
    return state(S)


# ---------------------------------------------------------------- search
class Search(BaseModel):
    id: str
    remove: list[str] = []


def _query(role: str, job_type: str) -> str:
    q = jobsdb.ROLE_QUERY.get(role) or role
    if job_type in ("internship", "", None) and "intern" not in q.lower():
        q += " intern"
    if job_type in ("full-time", "part-time"):
        q = q.replace(" intern", "")
    return q


def _fetch_all(S: dict) -> None:
    pr = S["v2"]["prefs"]
    countries = pr.get("countries") or ["Malaysia"]
    for role in pr["roles"]:
        q = _query(role, pr.get("job_type", "internship"))
        sources = [(f"Google Jobs · {c}", lambda c=c: jobsdb.fetch_jsearch(f"{q} {c}", pages=1,
                                                                          country=jobsdb.COUNTRY_CODE.get(c.lower(), "my")))
                   for c in countries[:3]]
        sources += [(f"Indeed · {c}", lambda c=c: jobsdb.fetch_indeed(q, jobsdb.COUNTRY_CODE.get(c.lower(), "my")))
                    for c in countries[:3]]
        sources += [(f"Adzuna · {c}", lambda c=c: jobsdb.fetch_adzuna(q, jobsdb.COUNTRY_CODE[c.lower()]))
                    for c in countries[:3] if jobsdb.COUNTRY_CODE.get(c.lower()) in {"sg", "gb", "us", "au", "in", "ca", "de", "nl", "nz", "fr", "es", "za"}]
        if pr.get("remote_ok", True) or pr.get("anywhere"):
            sources.append(("Remotive (remote, worldwide)", lambda: jobsdb.fetch_remotive(q.replace(" intern", ""))))
        if pr.get("anywhere") or {"germany", "netherlands", "france", "spain", "ireland"} & {c.lower() for c in countries}:
            sources.append(("Arbeitnow (Europe)", lambda: jobsdb.fetch_arbeitnow(q)))
        for label, fn in sources:
            e = step(S, "search", f"Searching {label} for “{role}”")
            con = jobsdb.db()
            con.execute("create table if not exists refreshed(query text primary key, at real, n int)")
            key = f"v2|{label}|{q}"
            row = con.execute("select at, n from refreshed where query=?", (key,)).fetchone()
            if row and time.time() - row["at"] < jobsdb.LIVE_TTL:
                e.update(state="done", summary=f"Up to date ({row['n']} listings, checked {round((time.time() - row['at']) / 60)} min ago)")
                continue
            try:
                rows = fn()
                jobsdb.save(rows)
                con.execute("insert or replace into refreshed values(?,?,?)", (key, time.time(), len(rows)))
                con.commit()
                e.update(state="done", summary=f"{len(rows)} live listings")
            except Exception as ex:  # quota/network: stored listings still work
                code = getattr(getattr(ex, "response", None), "status_code", 0)
                if code in (402, 403, 429):  # free monthly requests used up: skip this board quietly, not an error
                    e.update(state="done", summary="Skipped for now; using saved listings")
                else:
                    e.update(state="error", summary=f"Unavailable ({type(ex).__name__}); using saved listings")


def _in_scope(S: dict, jobs: list[dict]) -> list[dict]:
    """Country, radius and remote filters for any place on earth."""
    pr = S["v2"]["prefs"]
    loc = pr.get("location") or {}
    origin = (loc["lat"], loc["lon"]) if loc.get("lat") else None
    countries = {c.lower() for c in pr.get("countries") or []}
    radius = float(pr.get("radius_km") or 50)
    out, looked = [], 0
    for j in jobs:
        remote = bool(j.get("remote"))
        if remote and not (pr.get("remote_ok", True) or pr.get("anywhere")):
            continue
        c = (j.get("country") or "").lower()
        if not remote and not pr.get("anywhere") and countries and c and c not in countries:
            continue
        here = (j["lat"], j["lon"]) if j.get("lat") and j.get("lon") else locate(j.get("location", ""))
        if not here and origin and not remote and looked < 12 and j.get("location"):
            looked += 1  # Nominatim allows ~1 request/s; cached after the first time
            g = jobsdb.geocode(j["location"])
            here = (g["lat"], g["lon"]) if g else None
        d = round(km(origin, here), 1) if origin and here else None
        if not remote and not pr.get("anywhere") and d is not None and d > radius:
            continue
        out.append({**j, "distance_km": d})
    return out


def run_search(S: dict) -> None:
    v, pr = S["v2"], S["v2"]["prefs"]
    v["stage"] = "search"
    _fetch_all(S)
    e = step(S, "match", "Matching and scoring every listing")
    pool = _in_scope(S, [j for j in jobsdb.all_jobs() if j["skills"]])
    live = len(pool) >= 5
    if not live:  # every live search failed (quota, network): older saved listings beat an empty board, and the step says so
        pool = _in_scope(S, [j for j in jobsdb.all_jobs(None) if j["skills"]])
    hits = {j["id"]: j for role in pr["roles"] for j in matches(pool, role)}
    pool = list(hits.values()) if len(hits) >= 5 else pool
    cards = sorted((card(S, j) for j in pool), key=lambda c: (not c["stops"], c["chance"], c["fit"]), reverse=True)
    v["jobs"] = cards[:40]
    v["pool"] = [{"id": j["id"], "title": j["title"], "company": j["company"], "skills": sorted(j["skills"]),
                  "logo": j["logo"] if re.match(r"https://", j.get("logo") or "") else ""} for j in pool]  # the Unlock engine's market
    v["market"] = market(pool)  # stated pay, most-asked skills, freshness: counted from these listings, shown on the Jobs board
    e.update(state="done", summary=f"{len(pool)} listings {'seen live in the last day' if live else 'saved earlier (live search unavailable)'}, "
                                   f"showing the best {len(v['jobs'])}")
    S["fresh_v2"] = {"at": time.time(), "count": len(pool), "live": live}
    v["stage"] = "jobs"


@router.post("/api/v2/search")
def search(b: Search, x_passcode: str | None = Header(None)):
    S = session(b.id, x_passcode)
    for k in b.remove:
        S["profile"]["skills"].pop(k, None)
    if not S["profile"]["skills"]:
        raise HTTPException(400, "Keep at least one skill")
    S["profile"]["confirmed"] = True  # the user's own click on "Looks right, search"
    S["live"] = []
    S["v2"]["stage"] = "search"  # set before the thread starts so the first response already shows the search
    background(S, run_search)
    return state(S)


# ---------------------------------------------------------------- select + analysis + plan
class Select(BaseModel):
    id: str
    job_ids: list[str]


def analyse(S: dict, ids: list[str]) -> dict:
    v = S["v2"]
    have = S["profile"]["skills"]
    decisions, need, asked = {}, {}, {}
    for jid in ids:
        j = jobsdb.get(jid)
        c = next((x for x in v["jobs"] if x["id"] == jid), {})
        if not j:
            continue
        j = {**j, "distance_km": c.get("distance_km"), "country": c.get("country") or j.get("country", "")}
        d = decide(user_view(S, j), j)
        decisions[jid] = d
        for s, w in requirements(j)["importance"].items():
            need[s] = max(need.get(s, 0), w)
            asked[s] = asked.get(s, 0) + 1
    months = user_view(S)["months_experience"]
    proven = lambda s: s in have and evidence_level(have[s])[0] >= 0.55  # noqa: E731
    # Need: top importance (critical 1, high .67, preferred .33) scaled by how many selected jobs ask for it.
    # You: evidence strength (listed .35-.42, used .55-.6, GitHub .72, checkpoint .82) + a small experience bump.
    n = max(1, len(decisions))
    radar = sorted(({"skill": nice(s), "key": s, "you": skill_level(have.get(s), months),
                     "need": round(w / 3 * (0.7 + 0.3 * asked[s] / n), 2), "tier": w, "asked": asked[s],
                     "basis": evidence_level(have[s])[1] if s in have else "Not shown yet"} for s, w in need.items()),
                   key=lambda x: (-x["need"], x["you"]))[:12]
    nows = [d["now"]["chance"] for d in decisions.values()] or [0]
    preps = [d["prepared"]["chance"] for d in decisions.values()] or [0]
    gaps = sorted({g["skill"] for d in decisions.values() for g in d["gaps"]})
    cv = S["profile"].get("cv") or {}
    v["analysis"] = {
        "radar": radar, "decisions": decisions,
        # whole percents, like each job's estimate; days are JIA's estimate (chance.prep_days), for the longest single job
        "summary": {"jobs": len(decisions), "avg_now": round(sum(nows) / len(nows)), "avg_prepared": round(sum(preps) / len(preps)),
                    "gaps": len(gaps), "prep_days": max((d["prep_days"] for d in decisions.values()), default=prep_days(0))},
        "gap_skills": [nice(s) for s in gaps],
        "experience": {"months": user_view(S)["months_experience"], "entries": len(cv.get("experience", []))},
        "strengths": [f"{nice(s)} ({have[s] if len(have[s]) <= 70 else have[s][:70].rsplit(' ', 1)[0].rstrip(',;:(') + '…'})" for s, w in sorted(need.items(), key=lambda x: -x[1]) if proven(s)][:5]}
    return v["analysis"]


@router.post("/api/v2/select")
def select(b: Select, x_passcode: str | None = Header(None)):
    S = session(b.id, x_passcode)
    v = S["v2"]
    known = {j["id"] for j in v["jobs"]}
    ids = list(dict.fromkeys(i for i in b.job_ids if i in known))
    if not ids:
        raise HTTPException(400, "Pick at least one job")
    # Batches of BATCH: jobs already analysed stay in, new picks fill the next batch, the rest wait in v["queue"].
    kept = [i for i in ids if i in v["selected"]]
    fresh = [i for i in ids if i not in kept]
    take = BATCH - len(kept) % BATCH
    with _lock:
        v["selected"], v["queue"] = kept + fresh[:take], fresh[take:]
        v["plan"] = {k: c for k, c in v["plan"].items() if k in v["selected"]}  # choices for jobs no longer picked go
    _analyse_batch(S, len(fresh[:take]))
    return state(S)


class NextBatch(BaseModel):
    id: str


@router.post("/api/v2/next-batch")
def next_batch(b: NextBatch, x_passcode: str | None = Header(None)):
    """The next BATCH queued jobs join the same analysis (and later the same plan)."""
    S = session(b.id, x_passcode)
    v = S["v2"]
    known = {j["id"] for j in v["jobs"]}
    q = [i for i in v.get("queue") or [] if i in known and i not in v["selected"]]
    if not q:
        raise HTTPException(400, "No jobs are waiting. Pick more on the Jobs board.")
    with _lock:
        v["selected"], v["queue"] = v["selected"] + q[:BATCH], q[BATCH:]
    _analyse_batch(S, len(q[:BATCH]))
    return state(S)


def _analyse_batch(S: dict, added: int) -> None:
    v, t0 = S["v2"], time.time()
    with _lock:
        a = analyse(S, v["selected"])
    b = batch(v)
    note(S, "analyse", "Scoring your chances", f"Batch {b['n']} of {b['of']}: {added} new job{'s' if added != 1 else ''}, "
         f"{len(v['selected'])} in total, about {a['summary']['avg_now']}% now, {a['summary']['avg_prepared']}% prepared; "
         f"{a['summary']['gaps']} skill gap{'s' if a['summary']['gaps'] != 1 else ''}" + (f"; {b['left']} waiting" if b["left"] else ""), t0)
    v["stage"] = "analysis"


BATCH = 15  # jobs per analysis batch: keeps each analysis focused and the later tailoring affordable


def batch(v: dict) -> dict:
    """Batch progress: n of `of`, how many picked jobs still wait, and how many analysed jobs have no plan yet."""
    n, left = -(-len(v["selected"]) // BATCH), len(v.get("queue") or [])
    return {"n": max(1, n), "of": max(1, n + -(-left // BATCH)), "size": BATCH, "left": left,
            "unplanned": sum(i not in v["plan"] for i in v["selected"])}


class Plan(BaseModel):
    id: str
    choices: dict[str, str]


def project_for(gaps: set[str], wanted: set[str] = frozenset()) -> dict | None:
    """The portfolio project template that covers the most gap skills; with no gaps, the best showcase of the skills the
    jobs want. None only when no template touches either."""
    score = lambda p: (len(gaps & set(p["skills"])), len(wanted & set(p["skills"])))  # noqa: E731
    best = max(PROJECTS, key=score, default=None)
    return best if best and any(score(best)) else None


@router.post("/api/v2/plan")
def plan(b: Plan, x_passcode: str | None = Header(None)):
    S = session(b.id, x_passcode)
    t0, v = time.time(), S["v2"]
    v["plan"] = {k: ("prepare" if c == "prepare" else "apply") for k, c in b.choices.items() if k in v["selected"]}
    prep = [k for k, c in v["plan"].items() if c == "prepare"]
    gaps = {s for k in prep for g in (v["analysis"] or {}).get("decisions", {}).get(k, {}).get("gaps", []) for s in [g["skill"]]}
    # Always suggest a project: one that closes the gaps, else a stretch project that showcases what the jobs want.
    targets = prep or list(v["plan"])
    jobs = [j for j in (jobsdb.get(k) for k in targets) if j]
    wanted = {s for j in jobs for s in j.get("skills") or ()}
    t = project_for(gaps, wanted)
    if not t and wanted:  # no template fits these jobs: a showcase project built around their own top skills
        top = sorted(wanted)[:5]
        t = {"id": "showcase", "title": f"Showcase project for {jobs[0]['title'][:60]}: {', '.join(nice(s) for s in top[:3])}",
             "skills": top}
    if t and targets and t["id"] not in {p["template"] for p in v["projects"]}:
        v["projects"].append({"id": f"p{len(v['projects']) + 1}", "template": t["id"], "title": t["title"],
                              "skills": [nice(s) for s in t["skills"]], "gap_skills": [nice(s) for s in sorted(gaps & set(t["skills"]))],
                              "kind": "gap" if gaps & set(t["skills"]) else "showcase",
                              "brief": "", "steps": [], "status": "todo", "repo_url": "", "pages_url": "", "cv_line": "",
                              "for_jobs": targets})
    note(S, "plan", "Planning apply-now or prepare", f"{len(v['plan']) - len(prep)} apply now, {len(prep)} to prepare"
         + (f"; project: {v['projects'][-1]['title'][:70]}" if v["projects"] else ""), t0)
    if v.get("queue"):
        note(S, "plan", "Jobs still waiting", f"{len(v['queue'])} picked job{'s' if len(v['queue']) != 1 else ''} not analysed yet: "
             f"JIA will offer the next {min(BATCH, len(v['queue']))}", time.time())
    v["stage"] = "prepare" if prep else "cv"
    if prep and v.get("sample"):
        from .classroom import warm
        warm(S, prep)
    return state(S)


@router.get("/api/v2/state")
def get_state(id: str, x_passcode: str | None = Header(None)):
    return state(session(id, x_passcode))


AI_TOOLS = {"build_cv", "application_pack", "mock_interview", "interview_turn", "render_ui", "ai"}  # v1 steps made outside v2.step


@router.get("/api/v2/trace")
def trace(id: str, x_passcode: str | None = Header(None)):
    """'What JIA did': every step of this session, oldest first, with timing and whether code or AI did it."""
    S = session(id, x_passcode)
    log, now = S.setdefault("log", []), time.time()
    for e in S.get("trace", []) + S["live"]:  # steps made by agent.step directly (Ask JIA, v1 tools): stamped when first seen
        if not isinstance(e, _Step) and not e.get("_logged"):
            e.update(_logged=True, _open=e.get("state") == "running", t0=e.get("t0") or now)
            log.append(e)
    for e in log:
        if e.get("_open") and "t1" not in e and e.get("state") != "running":
            e["t1"] = now  # ponytail: finish time of a plain step is when a poll first saw it done
    del log[:-300]  # ponytail: keep the last 300 steps per session
    out = [{"tool": e.get("tool", ""), "label": e.get("label") or agent.LABELS.get(e.get("tool", ""), e.get("tool", "")),
            "summary": str(e.get("summary") or e.get("error") or "")[:200], "at": round(e["t0"], 2),
            "ms": round(((e.get("t1") or now) - e["t0"]) * 1000) if e.get("t1") or e.get("state") == "running" else None,
            "status": "blocked" if e.get("blocked") else e.get("state", "done"),
            "kind": "ai" if e.get("ai_calls") or e.get("tool") in AI_TOOLS else "code", "ai_calls": e.get("ai_calls", 0)}
           for e in sorted(log, key=lambda e: e["t0"])]
    return {"steps": out, "count": len(out), "ai_calls": sum(s["ai_calls"] for s in out), "busy": S["v2"]["busy"],
            "spend_usd": round(llm.spent(S["id"]), 4), "model": llm.MODEL}


class Stage(BaseModel):
    id: str
    stage: str


@router.post("/api/v2/stage")
def set_stage(b: Stage, x_passcode: str | None = Header(None)):
    """Journey rail: revisit any stage."""
    S = session(b.id, x_passcode)
    if b.stage in {"brief", "search", "jobs", "analysis", "decide", "prepare", "projects", "cv", "interview", "apply"}:
        S["v2"]["stage"] = b.stage
    return state(S)


# ---------------------------------------------------------------- small actions: add a skill
class Id(BaseModel):
    id: str


# Settings: API keys typed in the interface override the .env ones for this server process only. Nothing is written to
# disk, so after a restart the .env keys are used again. Keys are never sent back to the page, only their last 4 characters.
# ponytail: one set of keys for the whole server, not per session; per-session keys if several teams share one server.
KEY_NAMES = {"LLM_API_KEY": "AI model key", "JSEARCH_KEY": "Job search key (JSearch / OpenWebNinja)", "OPENAI_API_KEY": "Voice key (OpenAI, optional: otherwise the AI model key is used)"}
_ENV_KEYS = {n: os.getenv(n) or "" for n in KEY_NAMES}  # what .env gave at start-up (server.py loads it before importing this)


def _keys_view() -> list[dict]:
    out = []
    for n, label in KEY_NAMES.items():
        v = os.getenv(n) or ""
        out.append({"name": n, "label": label, "set": bool(v), "ends": v[-4:] if len(v) >= 12 else "",
                    "source": "none" if not v else "interface" if v != _ENV_KEYS[n] else ".env"})
    return out


class Keys(BaseModel):
    id: str
    keys: dict[str, str]  # name -> new key; "" = go back to the .env key


@router.get("/api/v2/settings/keys")
def get_keys(id: str, x_passcode: str | None = Header(None)):
    session(id, x_passcode)
    return {"keys": _keys_view()}


@router.post("/api/v2/settings/keys")
def set_keys(b: Keys, x_passcode: str | None = Header(None)):
    session(b.id, x_passcode)
    for n, v in b.keys.items():
        v = (v or "").strip()
        if n not in KEY_NAMES:
            raise HTTPException(400, f"Unknown key: {n}")
        if v and (len(v) > 300 or not re.fullmatch(r"[\x21-\x7e]+", v)):
            raise HTTPException(400, f"{KEY_NAMES[n]}: that doesn't look like an API key (no spaces, at most 300 characters).")
        if v or _ENV_KEYS[n]:
            os.environ[n] = v or _ENV_KEYS[n]
        else:
            os.environ.pop(n, None)
    llm.reload_keys()
    return {"keys": _keys_view()}


@router.get("/api/v2/skills")
def known_skills(id: str, x_passcode: str | None = Header(None)):
    session(id, x_passcode)
    return {"skills": sorted((nice(k) for k in SKILLS), key=str.lower)}


class AddSkill(BaseModel):
    id: str
    skill: str


@router.post("/api/v2/skills")
def add_skill(b: AddSkill, x_passcode: str | None = Header(None)):
    """Add a skill on the skill-check screen. Only skills JIA can match to jobs are accepted."""
    S = session(b.id, x_passcode)
    name = re.sub(r"\s+", " ", b.skill).strip()
    if not 1 <= len(name) <= 60:
        raise HTTPException(400, "Type a skill name (up to 60 characters).")
    k = canon(name)
    if not k:
        raise HTTPException(400, f"JIA doesn't know “{name}” yet. Pick a skill from the list so it can be matched to jobs.")
    if k in S["profile"]["skills"]:
        raise HTTPException(400, f"{nice(k)} is already on your list.")
    with _lock:
        S["profile"]["skills"][k] = "Told Unlockd: you added it on the skill check"
    return state(S)


# ---------------------------------------------------------------- "Try with a sample student": a random FICTIONAL persona
SAMPLE_PLACES = {  # country -> (city as typed in the brief, university). Fictional students at real, public universities.
    # Malaysia: Klang Valley campuses only, so the demo's auto-fillable listings (KL, Subang Jaya) sit inside the radius
    "malaysia": [("Sepang, Malaysia", "Xiamen University Malaysia"), ("Kuala Lumpur, Malaysia", "Universiti Malaya"),
                 ("Bandar Sunway, Malaysia", "Sunway University"), ("Cyberjaya, Malaysia", "Multimedia University")],
    "singapore": [("Singapore", "National University of Singapore"), ("Singapore", "Nanyang Technological University")],
    "indonesia": [("Jakarta, Indonesia", "Universitas Indonesia"), ("Bandung, Indonesia", "Institut Teknologi Bandung")],
    "thailand": [("Bangkok, Thailand", "Chulalongkorn University")], "vietnam": [("Ho Chi Minh City, Vietnam", "Vietnam National University")],
    "philippines": [("Quezon City, Philippines", "University of the Philippines")], "china": [("Shanghai, China", "Fudan University")],
    "hong kong": [("Hong Kong", "University of Hong Kong")], "japan": [("Tokyo, Japan", "Waseda University")],
    "india": [("Bengaluru, India", "Christ University"), ("Pune, India", "Savitribai Phule Pune University")],
    "pakistan": [("Lahore, Pakistan", "Lahore University of Management Sciences")], "bangladesh": [("Dhaka, Bangladesh", "BRAC University")],
    "australia": [("Melbourne, Australia", "Monash University")], "new zealand": [("Auckland, New Zealand", "University of Auckland")],
    "united kingdom": [("Manchester, United Kingdom", "University of Manchester")], "ireland": [("Dublin, Ireland", "University College Dublin")],
    "germany": [("Munich, Germany", "Technical University of Munich")], "netherlands": [("Amsterdam, Netherlands", "University of Amsterdam")],
    "france": [("Lyon, France", "Universite Claude Bernard Lyon 1")], "spain": [("Madrid, Spain", "Universidad Politecnica de Madrid")],
    "united states": [("Austin, United States", "University of Texas at Austin")], "canada": [("Toronto, Canada", "University of Toronto")],
    "united arab emirates": [("Dubai, United Arab Emirates", "University of Dubai")], "south africa": [("Cape Town, South Africa", "University of Cape Town")],
}
SAMPLE_LANG = {"indonesia": "Bahasa Indonesia", "thailand": "Thai", "vietnam": "Vietnamese", "china": "Mandarin", "hong kong": "Cantonese",
               "japan": "Japanese", "india": "Hindi", "pakistan": "Urdu", "bangladesh": "Bengali", "germany": "German", "netherlands": "Dutch",
               "france": "French", "spain": "Spanish", "philippines": "Filipino", "united arab emirates": "Arabic"}
SAMPLE_PAY = {"malaysia": 1200, "singapore": 1000}  # sample student's own floor (local currency, 0 = not set). MY: above the
# MySIP minimum RM600 (degree) and the RM800 GLC floor, within the RM500-1,600 stated in the Dec 2026 snapshot's MY listings.


def sample_persona(country: str, rng=None) -> dict:
    """A random fictional student whose name matches the country (a Malaysian Chinese name for Malaysia).
    Contacts are example.com / octocat only; the experience is ordinary and believable for a Year 2 student."""
    import random
    from .arena import cast  # the same per-country name pools as the interview panel
    rng = rng or random.Random()
    my_names = ["Tan Wei Ling", "Lim JIA Hui", "Ong Kai Xuan", "Chong Mei Yee", "Lee Zhi Hao", "Goh Shu Ting",  # fictional
                "Wong Jun Kit", "Ng Hui Min", "Teh Zi Yang", "Chan Xin Yi", "Yap JIA Wen", "Low Kah Meng"]
    c = country.strip().lower() if country.strip().lower() in SAMPLE_PLACES else "malaysia"
    try:
        who = {"name": rng.choice(my_names), "origin": "Chinese"} if c == "malaysia" else cast(c, n=1, rng=rng)[0]
    except Exception:  # noqa: BLE001  the pools belong to another module: never break the sample on them
        who = {"name": rng.choice(["Nur Aisyah", "Tan Wei Ming", "Kavitha Raj"]), "origin": "Malay"}
    city, uni = rng.choice(SAMPLE_PLACES[c])
    langs = ["English"] + (["Bahasa Malaysia"] if c == "malaysia" else [])
    extra = {"Chinese": "Mandarin", "Indian": "Tamil", "Malay": "Malay" if c == "singapore" else ""}.get(who.get("origin", ""), "") \
        if c in ("malaysia", "singapore") else SAMPLE_LANG.get(c, "")
    langs += [extra] if extra and extra not in langs else []
    centre = "Bright Minds Tuition Centre" if c in ("malaysia", "singapore", "india", "pakistan", "bangladesh") else "Bright Minds Learning Centre"
    short = "".join(w[0] for w in uni.split() if w[0].isupper())[:5]
    town = city.split(",")[0]
    return {"name": who["name"], "country": c.title() if c != "united arab emirates" else "United Arab Emirates", "city": city, "university": uni,
            "town": town, "centre": centre, "short": short,
            "email": "".join(re.findall(r"[a-z]+", who["name"].lower())[:2])[:14] + ".demo@example.com",
            "phone": "+60 12-000 0000" if c == "malaysia" else "+00 000 000 0000", "languages": langs, "salary": SAMPLE_PAY.get(c, 0),
            "experience": "Data & operations assistant, part-time, Corner Bean Café (6 months, 2025): built a Google Sheets sales "
                          "tracker for 3 outlets and used pivot tables to cut weekly stock waste by about 12%.\n"
                          f"Part-time tutor, {centre} (6 months, 2025): taught maths and Excel to 12 students a week.\n"
                          "Treasurer, campus Data Science Society: kept the society's budget and event sign-ups in Google Sheets."}


def sample_cv(pp: dict) -> bytes:
    """The persona's CV in a 'designer' two-column layout (the ATS check flags it, which is the point of the demo).
    A believable Year 3 data student aimed at data-analyst internships, whose listings JIA can auto-fill most often."""
    from html import escape as html_escape
    import pymupdf
    left = (f"CONTACT\n{pp['email']}\n{pp['phone']}\n{pp['city']}\n\n"
            "SKILLS\nSQL (PostgreSQL)\nExcel (pivot tables, XLOOKUP)\nGoogle Sheets\nPython (Pandas)\nPower BI\nLooker Studio\n"
            "Statistics\nData cleaning\nGit\n\n"
            "CERTIFICATES\nGoogle Data Analytics\nProfessional Certificate\n(Coursera, 2025)\n\nSQL (Intermediate)\n(HackerRank, 2025)\n\n"
            f"LANGUAGES\n{', '.join(pp['languages'])}")
    right = (f"{pp['name'].upper()}  (fictional demo persona)\nData Science student, Year 3\n"
             "Looking for a 3 to 6 month data analytics internship\n\n"
             "PROFILE\nThird-year Data Science student who turns messy spreadsheets into clear weekly reports. Comfortable "
             "with SQL, Excel and Power BI, and has cleaned and analysed more than 20,000 rows of real sales and survey data.\n\n"
             f"EDUCATION\nBSc (Hons) Data Science, {pp['university']}, 2023 - 2027 (expected)\n"
             "CGPA 3.61 / 4.00. Dean's List, 2 semesters\n"
             "Coursework: Database Systems, Statistical Inference, Data Visualisation, Business Intelligence, Machine Learning\n\n"
             "EXPERIENCE\nData & Operations Assistant (part-time), Corner Bean Café, Jun - Dec 2025\n"
             "- Built a Google Sheets sales tracker for 3 outlets, replacing paper logs\n"
             "- Used pivot tables to find slow-selling items; weekly stock waste fell by about 12%\n"
             f"Part-time Tutor, {pp['centre']}, Jan - Jun 2025\n"
             "- Taught Form 4 maths and Excel basics to 12 students a week\n\n"
             "PROJECTS\n"
             f"{pp['town']} Rental Price Dashboard (Python, Pandas, Power BI), 2025\n"
             "- Cleaned 8,400 public rental listings and built a dashboard comparing rent per sq ft across 12 areas\n"
             "Campus Café Sales Analysis (SQL, PostgreSQL), 2025\n"
             "- Loaded 14 months of anonymised till data (21,000 rows) and wrote queries for peak hours and top items\n"
             "- Presented 3 recommendations to the café manager; 2 were adopted\n"
             "Student Survey Insights (Excel, Statistics), 2024\n"
             "- Analysed 310 survey responses with chi-square tests to plan next year's workshops\n\n"
             "LEADERSHIP\n"
             "Treasurer, Data Science Society, 2025 - present\n"
             "- Keeps the society's budget and event sign-ups in Google Sheets\n"
             "Volunteer, campus open day 2025")
    with agent._files_lock, pymupdf.open() as doc:
        page = doc.new_page()
        page.draw_rect(pymupdf.Rect(0, 0, 200, 842), color=None, fill=(0.17, 0.2, 0.36))
        for y in (60, 250, 470):  # decorative 'icons' that ATS software can't read
            page.draw_circle((40, y), 9, color=None, fill=(0.98, 0.75, 0.2))
        for rect, text, css in ((pymupdf.Rect(58, 50, 198, 820), left, "color:#fff;font-size:9px;line-height:1.5"),
                                (pymupdf.Rect(220, 46, 570, 820), right, "font-size:9.5px;line-height:1.4")):
            html = "".join(  # ALL-CAPS lines are headings, the first line of the right column is the name
                f'<p style="font-size:17px;font-weight:bold;margin:0">{l}</p>' if text is right and i == 0 else
                f'<p style="font-weight:bold;letter-spacing:1px;margin:10px 0 2px 0">{l}</p>' if l.isupper() else
                f'<p style="margin:0{";font-size:7.5px" if "@" in l else ""}">{l or "&nbsp;"}</p>' if not l.startswith("- ") else f'<p style="margin:0 0 0 10px">&bull; {l[2:]}</p>'
                for i, l in enumerate(html_escape(x) for x in text.split("\n")) if l or text is left)
            spare, _ = page.insert_htmlbox(rect, f'<div style="font-family:sans-serif;{css}">{html}</div>', scale_low=1)
            assert spare >= 0, "sample CV text doesn't fit the page"  # nothing silently cut off
        return doc.tobytes()


@router.get("/api/v2/sample")
def sample(id: str, country: str = "Malaysia", x_passcode: str | None = Header(None)):
    from fastapi.responses import Response
    S = session(id, x_passcode)
    pp = sample_persona(country[:60])
    slug = re.sub(r"[^a-z]+", "_", pp["name"].lower()).strip("_")
    S["sample_pdf"] = pdf = sample_cv(pp)  # kept so "Preview CV" shows exactly this file
    return Response(pdf, media_type="application/pdf",
                    headers={"X-Sample": json.dumps({k: pp[k] for k in ("name", "country", "city", "salary", "experience")}),
                             "Content-Disposition": f'inline; filename="{slug}_demo_cv.pdf"'})


@router.get("/api/v2/sample/preview")
def sample_preview(id: str, page: int = 0, x_passcode: str | None = Header(None)):
    """The sample student's CV as a PNG page, for the brief's "Preview CV" sheet (rendered in code, no AI)."""
    import pymupdf
    from fastapi.responses import Response
    S = session(id, x_passcode)
    if not S.get("sample_pdf"):
        raise HTTPException(400, "Load a sample student first.")
    with agent._files_lock, pymupdf.open(stream=S["sample_pdf"], filetype="pdf") as doc:
        if not 0 <= page < doc.page_count:
            raise HTTPException(400, "That page doesn't exist.")
        png = doc[page].get_pixmap(dpi=130).tobytes("png")
        pages = doc.page_count
    return Response(png, media_type="image/png", headers={"X-Pages": str(pages), "Cache-Control": "no-store"})


# ---------------------------------------------------------------- the skill check's profile summary (all read in code, no AI call)
def _echo(e: dict, cv: dict) -> bool:
    """A typed line that only repeats a CV role or project (the summary shows it once; the skill evidence is kept)."""
    if not e.get("typed"):
        return False
    t = str(e.get("title") or "").lower()
    roles = [(str(x.get("title") or "").lower(), str(x.get("org") or "").lower()) for x in cv.get("experience") or [] if isinstance(x, dict) and not x.get("typed")]
    names = [str(x.get("name") or "").lower() for x in cv.get("projects") or [] if isinstance(x, dict)]
    return any(r and o and r in t and o in t for r, o in roles) or any(n and n in t for n in names)


@router.get("/api/v2/brief/summary")
def brief_summary(id: str, x_passcode: str | None = Header(None)):
    """What JIA read from the brief: study, experience, projects, languages. Only facts already in the session."""
    S = session(id, x_passcode)
    p, pr = S["profile"], S["v2"]["prefs"]
    cv = p.get("cv") or {}
    txt = lambda x, n=160: str(x or "").strip()[:n]  # noqa: E731
    return {"education": [{"school": txt(e.get("school")), "degree": txt(e.get("degree")), "dates": txt(e.get("dates"), 40)}
                          for e in cv.get("education") or [] if isinstance(e, dict) and (e.get("school") or e.get("degree"))][:3],
            "experience": [{"title": txt(e.get("title")), "org": txt(e.get("org")), "dates": txt(e.get("dates"), 40),
                            "bullets": [txt(b, 200) for b in (e.get("bullets") or [])[:2]], "typed": bool(e.get("typed"))}
                           for e in cv.get("experience") or [] if isinstance(e, dict) and e.get("title") and not _echo(e, cv)][:12],
            "projects": [{"name": txt(x.get("name")), "bullets": [txt(b, 200) for b in (x.get("bullets") or [])[:2]],
                          "tech": [txt(t, 40) for t in (x.get("tech") or [])[:8]]}
                         for x in cv.get("projects") or [] if isinstance(x, dict) and x.get("name")][:8],
            "languages": [txt(x, 40) for x in cv.get("languages") or []][:8],
            "certifications": [txt(x, 120) for x in cv.get("certifications") or []][:6],
            "other_skills": list(dict.fromkeys(txt(x, 60) for x in p.get("other_skills") or []))[:60],
            "location": txt((pr.get("location") or {}).get("label") or cv.get("location")),
            "months": pr.get("months_experience") if pr.get("months_experience") not in (None, "") else None}


class BriefMore(BaseModel):
    id: str
    text: str


@router.post("/api/v2/brief/more")
def brief_more(b: BriefMore, x_passcode: str | None = Header(None)):
    """'Anything else JIA should know?': read through the same parser as the typed experience, added to what was typed."""
    S = session(b.id, x_passcode)
    text = b.text.strip()
    if len(text) < 3:
        raise HTTPException(400, "Type a little more first.")
    if len(text) > 2000:
        raise HTTPException(400, "Keep it under 2,000 characters.")
    with _lock:
        cv = S["profile"].get("cv") or {}
        before = set(S["profile"]["skills"])
        typed = [x["title"] for x in cv.get("experience", []) if x.get("typed")]
        _experience(S, "\n".join(typed + [text])[:6000])
        new = sorted(set(S["profile"]["skills"]) - before)
        lines = sum(1 for ln in text.splitlines() if ln.strip())
        e = step(S, "experience", "Reading what you added")
        e.update(state="done", summary=f"{lines} line{'s' if lines != 1 else ''}; "
                                       + (f"new skills: {', '.join(nice(s) for s in new)}" if new else "no new skills, kept as context"))
    return state(S)
