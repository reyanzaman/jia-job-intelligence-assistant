"""Run: .venv\\Scripts\\python -m tests.test_core   (plain asserts, no framework)"""
from unlockd.engine import nearby, rank, unlock
from unlockd.skills import scam_flags, scan, scan_with_evidence

# --- skill extraction: aliases, word boundaries, no false hits
assert scan("Built a REST API in Python with FastAPI and Postgres, deployed via Docker") == \
    {"rest api", "python", "fastapi", "postgresql", "docker"}
assert scan("Java and JavaScript") == {"java", "javascript"}
assert "java" not in scan("JavaScript only")
assert "sql" not in scan("MySQL") and "mysql" in scan("MySQL")
assert "c++" in scan("C++ and C#") and "c#" in scan("C++ and C#")
assert scan("Sem 2, excellent grades, reactive") == set()          # no "sem", "excel", "react" false hits
assert scan_with_evidence("Skills\nPython, SQL\nProject: Flask app")["flask"] == "Project: Flask app"

# --- scam rules
assert scam_flags("Earn RM500 per day! Contact via WhatsApp. Small registration fee.")
assert not scam_flags("Software engineering intern, Python, apply through our careers page")

# --- radius filter: XMUM (Sepang) -> Cyberjaya is ~13 km, Penang is ~300 km
jobs = [
    {"id": "a", "title": "Backend Intern", "company": "A", "location": "Cyberjaya, Selangor", "skills": {"python", "sql", "docker"}},
    {"id": "b", "title": "Backend Intern", "company": "B", "location": "Penang", "skills": {"python", "sql"}},
    {"id": "c", "title": "Remote Intern", "company": "C", "location": "Penang", "remote": True, "skills": {"python"}},
]
near = {j["id"] for j in nearby(jobs, "XMUM Sepang", 30)}
assert near == {"a", "c"}, near
from unlockd.engine import relevant
pool = [{"title": t} for t in ["Software Engineer Intern", "Web Developer Intern", "Audit Intern", "Marketing Intern"]]
assert [j["title"] for j in relevant(pool, "Software / Backend", minimum=1)] == ["Software Engineer Intern", "Web Developer Intern"]
assert [j["title"] for j in relevant(pool, "Finance / Accounting", minimum=1)] == ["Audit Intern"]
assert len(relevant(pool, "Astronaut", minimum=1)) == 4          # nothing fits: fall back to the whole pool
from unlockd.skills import PLACES, locate
assert locate("XMUM, Sepang") == PLACES["xmum"]                      # first place named wins
assert locate("Jakarta, Indonesia; Kuala Lumpur, Malaysia") == PLACES["kuala lumpur"]

# --- ranking + unlock engine on a hand-built market
have = {"python", "sql"}
market = [
    {"id": "1", "title": "Data Intern", "company": "X", "skills": {"python", "sql"}},                       # qualified now
    {"id": "2", "title": "Backend Intern", "company": "Y", "skills": {"python", "fastapi", "docker"}},       # needs rest-api project
    {"id": "3", "title": "API Intern", "company": "Z", "skills": {"python", "postgresql", "rest api"}},      # needs rest-api project
    {"id": "4", "title": "ML Intern", "company": "W", "skills": {"python", "machine learning", "pandas"}},   # needs ml project
    {"id": "5", "title": "Unknown", "company": "V", "skills": set()},                                       # no skills -> ignored
]
r = rank(have, market, "data intern")
assert r[0]["id"] == "1" and r[0]["qualified"] and len(r) == 4
u = unlock(have, market)
assert u["qualified_now"] == 1 and u["total_jobs"] == 4
assert u["projects"][0]["id"] == "rest-api" and u["projects"][0]["unlocks"] == 2, u["projects"][0]
assert u["qualified_after"] == 4, u

# --- no-invention guard: a bullet claiming Kubernetes is dropped when the profile has no Kubernetes evidence
from unlockd.cv import guard, read_text, render, xray
t = {"summary": "Backend-focused CS student.",
     "experience": [{"title": "Intern", "org": "Demo Sdn Bhd", "dates": "2026",
                     "bullets": ["Built REST APIs in Python and FastAPI", "Deployed services on Kubernetes"]}],
     "projects": [{"name": "Campus Bus Tracker", "bullets": ["Flask app with PostgreSQL used by 200 students"]}],
     "skills_order": ["FastAPI", "Python"]}
removed = guard(t, {"python", "fastapi", "rest api", "flask", "postgresql"})
assert len(removed) == 1 and "kubernetes" in removed[0], removed
assert t["experience"][0]["bullets"] == ["Built REST APIs in Python and FastAPI"]
assert t["skills"][:2] == ["FastAPI", "Python"], t["skills"]

# --- render an ATS CV, then X-ray it: clean text, all sections found, keywords counted
import tempfile
from pathlib import Path
import pymupdf
tmp = Path(tempfile.mkdtemp())
profile = {"cv": {"name": "Aina Test (synthetic)", "email": "aina@example.com", "phone": "+60 12-345 6789",
                  "location": "Sepang", "links": [], "education": [{"school": "XMUM", "degree": "BSc Software Engineering",
                  "dates": "2024-2028", "details": "CGPA 3.6"}], "certifications": [], "languages": ["English", "Mandarin"],
                  "other_skills": []}}
files = render(profile, t, tmp / "cv")
x = xray(tmp / files["pdf"], {"python", "fastapi", "docker"})
assert x["ats_score"] >= 90 and not x["issues"], x
assert x["keywords"]["matched"] == ["fastapi", "python"] and x["keywords"]["missing"] == ["docker"], x["keywords"]
assert (tmp / files["docx"]).exists() and "Demo Sdn Bhd" in read_text(tmp / files["docx"])[0]

# --- OCR: the same CV as a photo gives (nearly) the same skills
with pymupdf.open(tmp / files["pdf"]) as d:
    d[0].get_pixmap(dpi=150).save(tmp / "photo.png")
ocr_text, method = read_text(tmp / "photo.png")
pdf_skills = scan(read_text(tmp / files["pdf"])[0])
assert method.startswith("OCR") and len(scan(ocr_text) & pdf_skills) >= 0.9 * len(pdf_skills), (scan(ocr_text), pdf_skills)
assert xray(tmp / "photo.png")["ats_score"] < 10   # an image CV is invisible to an ATS

# --- best_role: with the role left blank, JIA picks the type where the student already qualifies most
from unlockd.engine import best_role
pool = [{"title": "Data Analyst Intern", "skills": {"sql", "excel"}}, {"title": "Business Intelligence Intern", "skills": {"sql", "power bi"}},
        {"title": "Backend Developer Intern", "skills": {"java", "spring", "docker"}}, {"title": "Marketing Intern", "skills": {"seo"}}]
pick = best_role({"sql", "excel", "python"}, pool)
assert pick["role"] == "Data analyst" and pick["qualified"] == 1 and pick["listings"] == 2, pick
assert best_role({"seo"}, pool)["role"] == "Marketing"
assert best_role(set(), [])["role"] == ""

# --- model text shown on screen: a stray escape like · becomes the real character
from unlockd.agent import _s
assert _s("Cheat sheet " + chr(92) + "u00b7 RGA") == "Cheat sheet · RGA" and _s("plain") == "plain"

# --- a failed AI call mid-turn rolls the history back, so the student's next message still works
from types import SimpleNamespace
from unlockd import agent as ag
calls = []
def fake_chat(messages, session, tools=None, as_json=False):
    calls.append(1)
    if len(calls) == 1:  # first: the model asks for a tool
        tc = SimpleNamespace(id="t1", function=SimpleNamespace(name="checklist_status", arguments="{}"))
        return SimpleNamespace(tool_calls=[tc], content=None, model_dump=lambda **k: {"role": "assistant", "tool_calls": [{"id": "t1"}]})
    raise RuntimeError("503 overloaded")  # then the service fails
real_chat, ag.llm.chat = ag.llm.chat, fake_chat
S = ag.new_session()
n = len(S["messages"])
try:
    ag.turn(S, "hello")
    raise AssertionError("turn should re-raise")
except RuntimeError:
    pass
finally:
    ag.llm.chat = real_chat
assert len(S["messages"]) == n, S["messages"][n:]
assert all(e["state"] != "running" for e in S["live"])

# --- live refresh: fetches once, then serves from the store until the TTL passes
from unlockd import jobs as J
J.DB, real_fetch, n_calls = tmp / "live.db", J.fetch_jsearch, []
J.fetch_jsearch = lambda q, pages=1: n_calls.append(q) or [{"id": "js-1", "title": "Data Analyst Intern", "company": "Q", "location": "Cyberjaya",
                                                        "description": "SQL and Python", "url": "", "source": "test", "posted": "2099-01-01"}]
import os as _os
_os.environ.setdefault("JSEARCH_KEY", "test")
first, again = J.refresh("Data analyst"), J.refresh("Data analyst")
assert first["new"] == 1 and not first["cached"] and again["cached"] and len(n_calls) == 1, (first, again, n_calls)
assert n_calls[0] == "data analyst intern Malaysia" and [j["id"] for j in J.all_jobs()] == ["js-1"]
J.save([{**J.all_jobs()[0], "id": "js-old", "title": "Old Intern", "posted": "2001-01-01", "description": "x"}])
assert "js-old" not in {j["id"] for j in J.all_jobs()}  # stale listings are hidden
J.save([{**J.all_jobs()[0], "id": "js-gone", "title": "Gone Intern", "description": "x"}])
J.db().execute("update jobs set fetched_at=? where id='js-gone'", (__import__("time").time() - 3 * 86400,)).connection.commit()
assert "js-gone" not in {j["id"] for j in J.all_jobs()} and "js-gone" in {j["id"] for j in J.all_jobs(None)}  # no longer in live resultsJ.fetch_jsearch = real_fetch

print("all core checks passed")

# --- chance of success: monotone in skills, preparing helps, hard stops force Skip
from unlockd.chance import chance, decide
job = {"title": "Data Analyst Intern", "skills": {"python", "sql", "power bi"}, "posted": "",
       "description": "Requirements: must know Python and SQL. Power BI is a plus."}
weak = {"skills": {"python": "you listed it"}, "ats": 50}
strong = {"skills": {"python": "Project: x", "sql": "Project: y", "power bi": "Job: z"}, "ats": 90, "letter": True, "interview": 80}
assert chance(weak, job)["chance"] < chance(strong, job)["chance"]
d = decide(weak, job)
assert d["prepared"]["chance"] > d["now"]["chance"] and d["gaps"][0]["skill"] == "sql", d["gaps"]
visa = {**job, "description": job["description"] + " Applicants must have the right to work in Singapore. No visa sponsorship."}
r = chance({**strong, "work_rights": ["Malaysia"], "country_of_job": "Singapore"}, visa)
assert r["band"] == "Skip" and r["stops"], r
# radar level is evidence-based and monotonic: listed < described < used < GitHub < checkpoint; months only nudge it
from unlockd.chance import overqualified, requirements, skill_level
lv = [skill_level(e) for e in ("Told Unlockd: you listed it", "CV: Listed in skills: Python", "CV: built a shuttle tracker in Python and Flask for 40 students",
                               "Experience: tutor using Excel", "GitHub repo a/b", "JIA course checkpoint (score 90)")]
assert lv == sorted(lv) and lv[0] < 0.45 and lv[-1] < 0.9, lv
assert skill_level("CV: Python", 6) < skill_level("CV: Python", 48) <= skill_level("CV: Python") + 0.1 and skill_level(None) == 0
# never "nothing to gain": always a next step; overqualified only with lots of experience AND proven core skills
assert d["next_step"] and not d["overqualified"]
intern = requirements(job)
pro = {"skills": {s: "GitHub repo x/y" for s in ("python", "sql", "power bi")}, "months_experience": 48}
assert overqualified(pro, intern) and decide(pro, job)["overqualified"] and "overqualified" in decide(pro, job)["next_step"]
assert not overqualified({**pro, "months_experience": 12}, intern)                            # not enough experience
assert not overqualified({**pro, "skills": {**pro["skills"], "sql": "you listed it"}}, intern)  # core skill only claimed
assert decide({**pro, "months_experience": 12}, job)["next_step"]
print("chance checks passed")

# --- competitive interview: speech delivery is measured in code
from unlockd.arena import delivery
d = delivery("um so basically I built a dashboard and um it helped the team " * 3, 12, True)
assert d["fillers"] == 9 and d["pace"] == "too fast", d
assert "wpm" not in delivery("typed answer here", None, False)
from unlockd.arena import cast, probe_for, est_minutes, VOICES, NAMES
import random as _r
for _ in range(30):  # names come from the user's country pool, each speaker gets a distinct gender-matched voice
    ppl = cast("malaysia", avoid="Aina", rng=_r.Random())
    assert len({p["name"] for p in ppl}) == 4 and len({p["voice"] for p in ppl}) == 4, ppl
    assert all(p["voice"] in VOICES[p["gender"]] for p in ppl)
    pool = {n.strip() for g in NAMES["malaysia"].values() for side in g for n in side.split(",")}
    assert all(p["name"] in pool for p in ppl)
assert probe_for("I did it.", "behavioural").startswith("That's thin")
assert "YOU" in probe_for("we planned it and we built it and we shipped it, our team was great " * 3, "behavioural")
assert probe_for("I cleaned 2,000 rows of survey data in pandas, built the dashboard myself and my lecturer used it in class "
                 "for three weeks; I also wrote the tests and documented every step so the next student could reuse it", "behavioural") == ""
assert est_minutes(4) == 14  # a welcome, then the student and two rivals per question
from unlockd.arena import _country
assert _country({"v2": {"prefs": {"location": {"label": "XMUM", "country": ""}, "countries": ["Malaysia"]}}}) == "malaysia"
assert _country({"v2": {"prefs": {}}}, {"country": "UK"}) == "united kingdom"
from unlockd.arena import peer_plan, peer_adjust, PEER_DECLINED
for _ in range(50):  # at most one candidate-to-candidate question a round, the student at most once, nobody asks themself
    pl = peer_plan(_r.Random(), 4)
    assert len(pl) == 4 and sum(1 for x in pl if x and x["to"] == "user") <= 1 and all(not x or x["from"] != x["to"] for x in pl)
_a = {"rounds": [{"challenge": {"q": "Why?", "a": "(chose not to answer)", "declined": True}},
                 {"peer": {"from": "rival_peer", "to": "rival_strong", "q": "Numbers?", "a": "Thirty percent."}}]}
assert peer_adjust(_a, "user", 9) == [{"points": -PEER_DECLINED, "reason": "Declined another candidate's question"}]  # no credit
assert peer_adjust(_a, "rival_strong", 8)[0]["points"] == 2.0 and peer_adjust(_a, "rival_strong", 5) == []
assert peer_adjust(_a, "rival_talker", 10) == []  # nobody asked them anything
print("arena checks passed")


# --- llm: a quota (429) on every key for the main model falls back to the lighter model --------------------
def _check_quota_fallback():
    import httpx
    from openai import RateLimitError
    from unlockd import llm
    calls = []

    class Fake:
        def with_options(self, **_): return self
        @property
        def chat(self): return self
        @property
        def completions(self): return self
        def create(self, model, **_):
            calls.append(model)
            if model == llm.MODEL:
                raise RateLimitError("quota", response=httpx.Response(429, request=httpx.Request("POST", "http://x")), body=None)
            return type("R", (), {"usage": None, "choices": [type("C", (), {"message": type("M", (), {"content": "ok"})()})()]})()
    saved = (llm.KEYS, llm.client, llm.FALLBACK, dict(llm._key_cool), dict(llm._model_cool), llm._check_budget)
    try:
        llm.KEYS, llm.FALLBACK = ["a", "b"], "lite"
        llm.client = lambda i: Fake()
        llm._check_budget = lambda s: None
        llm._key_cool.clear(); llm._model_cool.clear()
        llm.chat([{"role": "user", "content": "hi"}])
        assert calls[-1] == "lite" and calls.count(llm.MODEL) == 2, calls  # both keys tried on main, then the fallback
        assert llm._model_cool.get(llm.MODEL, 0) > 0
    finally:
        llm.KEYS, llm.client, llm.FALLBACK = saved[0], saved[1], saved[2]
        llm._key_cool.clear(); llm._key_cool.update(saved[3]); llm._model_cool.clear(); llm._model_cool.update(saved[4])
        llm._check_budget = saved[5]
    print("llm quota fallback checks passed")


_check_quota_fallback()


def _check_memory_and_rating():
    """Ask JIA's session note, history trimming, the CV rating and the sample student. No API calls."""
    import random
    from unlockd import agent, resume, v2
    from unlockd.agui import _context
    S = agent.new_session()
    S["profile"]["skills"] = {"python": "CV: Campus Shuttle Tracker", "sql": "Experience: tutor database"}
    S["profile"]["cv"] = {"name": "Test Student", "experience": [{"title": "Part-time tutor, Bright Minds (6 months)", "org": "", "dates": ""}]}
    S["v2"] = {"stage": "cv", "prefs": {"roles": ["Data analyst"], "location": {"label": "Sepang, Malaysia"}, "radius_km": 40, "countries": ["Malaysia"]},
               "jobs": [{"id": "j1", "title": "Data Intern", "company": "Acme", "chance": 31.5, "band": "Maybe", "fit": 0.5, "missing": ["Tableau"]},
                        {"id": "j2", "title": "BI Intern", "company": "Beta", "chance": 12.0, "band": "Long shot", "fit": 0.2, "missing": []}],
               "selected": ["j1"], "plan": {"j1": "apply"}, "analysis": {"summary": {"avg_now": 31.5, "avg_prepared": 50}, "gap_skills": ["Tableau"],
                                                                         "decisions": {"j1": {"prepared": {"chance": 50.0}, "prep_days": 6}}},
               "projects": [], "resume": None, "applications": {"j1": {"status": "submitted"}}, "interview": {"j1": {"readiness": 72, "turns": 4, "mode": "competitive", "rank": 2}},
               "course": {"status": "idle"}}
    c = _context(S)
    for must in ("Test Student", "Python (CV: Campus Shuttle Tracker)", "Part-time tutor", "Data analyst", "Sepang", "job_id j1",
                 "chance now 31.5%", "if prepared 50.0%", "highest chance overall: Data Intern at Acme 31.5%", "readiness 72/100", "ranked 2 of 4",
                 "Data Intern at Acme: submitted", "Tableau"):
        assert must in c, (must, c)
    assert len(c) < 4000, len(c)
    # history: old turns shrink to words only, the newest stay whole, system notes are dropped
    msgs = [{"role": "system", "content": "old note"}]
    for i in range(30):
        msgs += [{"role": "user", "content": f"q{i} " + "x" * 900}, {"role": "assistant", "content": "", "tool_calls": [{"id": f"t{i}"}]},
                 {"role": "tool", "tool_call_id": f"t{i}", "content": "y" * 900}, {"role": "assistant", "content": f"a{i}"}]
    h = agent.history(msgs)
    assert h[0]["role"] == "user" and not any(m["role"] == "system" for m in h)
    assert h[-1]["content"] == "a29" and sum(m["role"] == "tool" for m in h) == 3       # last 3 turns keep their tool calls
    assert all(len(m.get("content") or "") <= 400 for m in h[:-12])                    # older turns are clipped
    assert sum(len(str(m)) for m in h) < 16000
    # CV rating: computed in code, honest labels, only cited sources
    r = resume.validate({"basics": {"name": "Test Student", "email": "t@example.com", "summary": "Data student who builds things.",
                                    "profiles": [{"network": "LinkedIn", "url": "https://linkedin.com/in/test"}]},
                         "work": [{"name": "Acme", "position": "Intern", "highlights": ["Cut report time by 40%", "Led a team of 4", "Wrote the the docs",
                                                                                         "Fixed 12 bugs", "Served 300 users", "Saved RM2,000"]}]})
    out = resume.measure(r, "word " * 520, 1, 92, {"python", "sql"})
    m = {x["key"]: x for x in out["measures"]}
    assert m["metrics"]["verdict"] == "ahead" and m["words"]["verdict"] == "ahead" and m["linkedin"]["verdict"] == "ahead"
    assert out["overall"]["label"] == "Ahead of most" and out["overall"]["of"] == 3
    assert m["typos"]["verdict"] == "below" and "repeats" in m["typos"]["fix"]
    assert m["pages"]["verdict"] == "info" and m["keywords"]["verdict"] == "below"
    assert all(x["source"]["url"].startswith("https://") and x["source"]["kind"] in ("industry data", "survey", "official") for x in out["measures"])
    assert not any("75%" in x["note"] for x in out["measures"])                        # the ATS-rejection myth never appears
    weak = resume.measure(resume.validate({"basics": {"name": "A"}, "work": [{"name": "B", "position": "C", "highlights": ["Helped in 2025"]}]}), "w " * 100, 1, 60, set())
    assert weak["overall"]["label"] == "Typical" and weak["measures"][0]["verdict"] == "behind" and "keywords" not in {x["key"] for x in weak["measures"]}
    # sample student: name matches the country, contacts are fictional
    for country in ("Malaysia", "United Kingdom", "Japan"):
        pp = v2.sample_persona(country, random.Random(7))
        assert pp["email"].endswith("@example.com") and country.split()[-1] in pp["city"], pp
    names = {v2.sample_persona("Malaysia", random.Random(i))["name"] for i in range(12)}
    assert len(names) > 3 and "Aina Rahman" not in names, names
    print("memory, rating and sample checks passed")


_check_memory_and_rating()


def _check_unlock_and_trace():
    """The Unlock engine per project (counts, unlocked companies, chance lift, the honest zero) and the activity log. No API calls."""
    from unlockd import agent, jobs as jobsdb, llm, v2
    S = agent.new_session()
    S["profile"]["skills"] = {"python": "CV: listed in skills", "sql": "Experience: tutor database"}
    pool = [{"id": "u1", "title": "Data Intern", "company": "Acme", "skills": ["python", "sql"], "logo": ""},               # qualified now
            {"id": "u2", "title": "Backend Intern", "company": "Beta", "skills": ["python", "fastapi", "docker"], "logo": ""},  # 1/3 -> 3/3
            {"id": "u3", "title": "API Intern", "company": "Gamma", "skills": ["python", "docker", "rest api", "git"], "logo": ""},
            {"id": "u4", "title": "Frontend Intern", "company": "Delta", "skills": ["react", "typescript", "css"], "logo": ""},
            {"id": "u5", "title": "Mystery Intern", "company": "Eps", "skills": [], "logo": ""}]                               # no skills: not counted
    S["v2"] = {"stage": "projects", "busy": False, "prefs": {"radius_km": 50, "countries": ["Malaysia"]}, "selected": ["u2"],
               "jobs": [{"id": "u2", "title": "Backend Intern", "company": "Beta", "distance_km": 10, "country": "Malaysia", "logo": ""}],
               "pool": pool, "plan": {"u2": "prepare"}, "analysis": None, "applications": {}, "interview": {}, "resume": None,
               "course": {}, "projects": [{"id": "p1", "template": "rest-api", "title": "Deployed REST API with auth and tests",
                                           "skills": ["Python", "FastAPI"], "status": "todo", "for_jobs": ["u2"]},
                                          {"id": "p2", "template": "ml-service", "title": "ML prediction model served behind an API",
                                           "skills": ["Python"], "status": "todo", "for_jobs": ["u2"]}]}
    desc = {"u2": "You must have Python, FastAPI and Docker. Internship for students."}
    real_get = jobsdb.get
    jobsdb.get = lambda jid: {**{k: x[k] for x in pool if x["id"] == jid for k in ("id", "title", "company")}, "skills": {s for x in pool if x["id"] == jid for s in x["skills"]},
                              "description": desc.get(jid, ""), "location": "Cyberjaya", "url": "", "source": "test", "posted": "", "country": "Malaysia"} \
        if any(x["id"] == jid for x in pool) else None
    try:
        v2._unlock_all(S)
    finally:
        jobsdb.get = real_get
    u = S["v2"]["projects"][0]["unlock"]
    assert (u["total"], u["now"], u["after"], u["gained"], u["pct"]) == (4, 1, 3, 2, 200), u
    assert u["new_skills"] == ["Docker", "FastAPI", "Git", "PostgreSQL", "REST APIs", "Testing"], u["new_skills"]
    assert [e["company"] for e in u["examples"]] == ["Beta", "Gamma"] and u["examples"][0]["chosen"]     # the student's pick comes first
    assert u["proves"] == ["Python"]                                                                     # listed-only skill gets public proof
    assert u["lift"] == [], u["lift"]                                                                    # callback-chance panel removed
    z = S["v2"]["projects"][1]["unlock"]                                                                 # honest zero: opens nothing here
    assert (z["gained"], z["after"], z["pct"], z["examples"]) == (0, 1, 0, []), z
    assert "_t0" not in u and "_t0" not in z
    # activity log: code steps with timings, an AI call inside a step counts towards it, one outside becomes its own step
    S["live"] = []
    e = v2.step(S, "match", "Matching your skills")
    fake = v2._traced(lambda messages, session="-", tools=None, as_json=False: {"ok": 1})
    fake([], S["id"])
    e.update(state="done", summary="2 skills")
    fake([], session=S["id"])
    S["live"].append({"tool": "find_internships", "label": "Searching", "state": "done", "summary": "", "blocked": False, "error": None})
    real_session, real_spent = v2.session, llm.spent
    v2.session, llm.spent = (lambda sid, pc: S), (lambda sid=None: 0.0123)
    try:
        t = v2.trace(S["id"])
    finally:
        v2.session, llm.spent = real_session, real_spent
    by = {s["label"]: s for s in t["steps"]}
    assert by["Matching your skills"]["kind"] == "ai" and by["Matching your skills"]["ai_calls"] == 1 and by["Matching your skills"]["ms"] is not None
    assert by["Running the Unlock engine"]["kind"] == "code" and by["Running the Unlock engine"]["status"] == "done"
    assert by["Writing with AI"]["kind"] == "ai" and by["Searching"]["ms"] is None                       # a plain step first seen done: no made-up time
    assert t["ai_calls"] == 2 and t["spend_usd"] == 0.0123 and t["count"] == len(t["steps"]) == 5, t
    print("unlock engine and activity log checks passed")


_check_unlock_and_trace()


def _check_batch_queue():
    """40 picked jobs: analysed 15 at a time, the rest queued in the session, merged into one analysis and plan. No AI calls."""
    from fastapi.testclient import TestClient
    from unlockd import agent, jobs as jobsdb, server
    from unlockd.chance import CEILING, decide
    server.PASSCODE = ""
    c = TestClient(server.app)
    S = agent.new_session()
    S["profile"]["skills"] = {"python": "CV: listed in skills", "sql": "Experience: tutor database"}
    ids = [f"b{i}" for i in range(40)]
    S["v2"] = {"stage": "jobs", "busy": False, "prefs": {}, "selected": [], "plan": {}, "analysis": None, "applications": {},
               "interview": {}, "resume": None, "course": {}, "projects": [],
               "jobs": [{"id": i, "title": f"Data Intern {i}", "company": f"Co {i}", "distance_km": 5, "country": "Malaysia", "logo": ""} for i in ids]}
    real_get = jobsdb.get
    jobsdb.get = lambda jid: {"id": jid, "title": f"Data Intern {jid}", "company": f"Co {jid}", "skills": {"python", "sql", "power bi"},
                              "description": "Must know Python and SQL. Power BI is a plus.", "posted": "", "country": "Malaysia",
                              "location": "Sepang", "url": "", "source": "test"} if jid in ids else None
    try:
        r = c.post("/api/v2/select", json={"id": S["id"], "job_ids": ids}).json()
        assert r["selected"] == ids[:15] and r["queue"] == ids[15:] and r["stage"] == "analysis", r["queue"]
        assert r["batch"] == {"n": 1, "of": 3, "size": 15, "left": 25, "unplanned": 15}, r["batch"]
        assert len(r["analysis"]["decisions"]) == 15 and all(d["verdict"] in ("apply", "prepare") for d in r["analysis"]["decisions"].values())
        r = c.post("/api/v2/plan", json={"id": S["id"], "choices": {i: "apply" for i in ids[:15]}}).json()
        assert r["queue"] == ids[15:] and r["batch"]["unplanned"] == 0                       # never silently dropped
        r = c.post("/api/v2/next-batch", json={"id": S["id"]}).json()
        assert r["selected"] == ids[:30] and len(r["analysis"]["decisions"]) == 30 and r["stage"] == "analysis"
        assert r["batch"] == {"n": 2, "of": 3, "size": 15, "left": 10, "unplanned": 15} and r["plan"] == {i: "apply" for i in ids[:15]}
        r = c.post("/api/v2/plan", json={"id": S["id"], "choices": {i: "prepare" for i in ids[:30]}}).json()
        assert len(r["plan"]) == 30                                                            # merged into the same plan
        r = c.post("/api/v2/next-batch", json={"id": S["id"]}).json()
        assert len(r["selected"]) == 40 and r["queue"] == [] and r["batch"]["n"] == r["batch"]["of"] == 3
        assert c.post("/api/v2/next-batch", json={"id": S["id"]}).status_code == 400
        # a new pick keeps what's analysed and fills the next batch with the new ones
        r = c.post("/api/v2/select", json={"id": S["id"], "job_ids": ids[:10]}).json()
        assert r["selected"] == ids[:10] and r["queue"] == [] and r["batch"]["of"] == 1
        assert any("Batch" in e["summary"] for e in S["log"])
    finally:
        jobsdb.get = real_get
    # chance: preparing lifts a partial match a lot, a weak one more, and nothing passes the ceiling
    job = {"title": "Data Intern", "skills": {"python", "sql", "power bi"}, "posted": "", "description": "Must know Python and SQL. Power BI is a plus."}
    mid = decide({"skills": {"python": "CV: listed in skills"}, "ats": 60, "months_experience": 3}, job)
    assert mid["now"]["chance"] < 15 and 30 <= mid["prepared"]["chance"] <= 100 * CEILING and mid["verdict"] == "prepare", mid["prepared"]["chance"]
    print("batch queue checks passed")


_check_batch_queue()


def _check_brief_summary_and_preview():
    """The skill check's summary, 'Anything else JIA should know?' and the sample CV preview. No API calls."""
    from fastapi.testclient import TestClient
    from unlockd import agent, server
    server.PASSCODE = ""
    c = TestClient(server.app)
    sid = c.post("/api/session").json()["id"]
    assert c.get("/api/v2/sample/preview", params={"id": sid}).status_code == 400          # nothing to preview yet
    assert c.get("/api/v2/sample", params={"id": sid, "country": "Malaysia"}).content[:4] == b"%PDF"
    png = c.get("/api/v2/sample/preview", params={"id": sid})
    assert png.status_code == 200 and png.content[:4] == b"\x89PNG" and png.headers["x-pages"] == "1"
    S = agent.SESSIONS[sid]
    S["profile"]["cv"] = {"education": [{"school": "Xiamen University Malaysia", "degree": "BSc", "dates": ""}],
                          "experience": [{"title": "Part-time tutor (6 months)", "typed": True}], "projects": [{"name": "Shuttle app", "tech": ["Flask"]}]}
    st = c.post("/api/v2/brief/more", json={"id": sid, "text": "Hackathon (2 days): built a Power BI dashboard"}).json()
    assert "power bi" in {k["key"] for k in st["profile"]["skills"]} and st["steps"][-1]["summary"].endswith("Power BI")
    s = c.get("/api/v2/brief/summary", params={"id": sid}).json()
    assert [e["title"] for e in s["experience"]] == ["Part-time tutor (6 months)", "Hackathon (2 days): built a Power BI dashboard"]  # added, not replaced
    assert s["education"][0]["school"] == "Xiamen University Malaysia" and s["projects"][0]["tech"] == ["Flask"]
    assert c.post("/api/v2/brief/more", json={"id": sid, "text": "  "}).status_code == 400
    print("brief summary and CV preview checks passed")


_check_brief_summary_and_preview()


def _check_market_facts():
    """Stated pay is read from the listing text only (RM, monthly, 300-10,000); counts and freshness come from the listings."""
    import time
    from unlockd.chance import prep_days
    from unlockd.engine import market, pay
    assert pay({"description": "Paid internship: RM800–1,000 monthly allowance"}) == (800, 1000)
    assert pay({"description": "offers MYR 1,000 monthly"}) == (1000, 1000)
    assert pay({"description": "a RM 5,000 million company"}) is None and pay({"description": "RM50 per month"}) is None
    day = time.strftime("%Y-%m-%d")
    m = market([{"skills": {"sql", "excel"}, "description": "RM900 monthly allowance", "posted": day},
                {"skills": {"sql"}, "description": "", "posted": "2020-01-01"}])
    assert m["pay"] == {"stated": 1, "low": 900, "high": 900, "median": 900} and m["top_skills"][0] == {"skill": "SQL", "count": 2}
    assert m["fresh_14d"] == 1 and m["dated"] == 2
    assert prep_days(0) == 3 and prep_days(1) == 7 and prep_days(9) == 21  # capped at the 3 gaps prepared() assumes
    print("market facts checks passed")


_check_market_facts()


def _check_key_settings():
    """Settings: a typed key overrides .env for this process, is never echoed back, and "" returns to the .env key."""
    import os
    from fastapi.testclient import TestClient
    from unlockd import llm, server, v2
    server.PASSCODE = ""
    c = TestClient(server.app)
    sid = c.post("/api/session").json()["id"]
    before = os.environ.get("JSEARCH_KEY")
    r = c.post("/api/v2/settings/keys", json={"id": sid, "keys": {"JSEARCH_KEY": "test-key-abcd1234"}}).json()
    k = next(x for x in r["keys"] if x["name"] == "JSEARCH_KEY")
    assert k["source"] == "interface" and k["ends"] == "1234" and "test-key" not in str(r) and os.environ["JSEARCH_KEY"] == "test-key-abcd1234"
    assert c.post("/api/v2/settings/keys", json={"id": sid, "keys": {"PATH": "x"}}).status_code == 400            # only the listed keys
    assert c.post("/api/v2/settings/keys", json={"id": sid, "keys": {"LLM_API_KEY": "has space"}}).status_code == 400
    r = c.post("/api/v2/settings/keys", json={"id": sid, "keys": {"JSEARCH_KEY": ""}}).json()
    assert os.environ.get("JSEARCH_KEY") == before and next(x for x in r["keys"] if x["name"] == "JSEARCH_KEY")["source"] != "interface"
    assert llm.KEYS == [k for k in (os.getenv("LLM_API_KEY"), os.getenv("LLM_API_KEY_BACKUP")) if k]
    print("key settings checks passed")


_check_key_settings()


def _check_brief_not_reread():
    """'Edit brief' then 'Read my brief' with nothing changed: the experience and files are not read again."""
    import json
    from fastapi.testclient import TestClient
    from unlockd import agent, server
    server.PASSCODE = ""
    c = TestClient(server.app)
    sid = c.post("/api/session").json()["id"]
    form = {"id": sid, "prefs": json.dumps({"roles": ["Data analyst"], "location": {"label": "Sepang", "lat": 2.8, "lon": 101.7, "country": "Malaysia"},
                                            "countries": ["Malaysia"], "work_rights": ["Malaysia"], "name": "Test Student", "email": "t@example.com"}),
            "skills": "Python, SQL", "experience": "Part-time tutor: taught Excel to 12 students"}
    import io
    from docx import Document
    d, buf = Document(), io.BytesIO()
    d.add_paragraph("Test Student"); d.add_paragraph("Skills: Python, SQL, Excel"); d.save(buf)
    cv = ("cv.docx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    for _ in range(2):
        r = c.post("/api/v2/brief", data=form, files={"cv": cv})
        assert r.status_code == 200, r.text
    log = agent.SESSIONS[sid]["log"]
    assert sum(e["tool"] == "experience" for e in log) == 1 and sum(e["tool"] == "read_cv" for e in log) <= 1, [e["tool"] for e in log]
    form["experience"] += "\nCampus app: built with Flask"
    c.post("/api/v2/brief", data=form, files={"cv": cv})
    assert sum(e["tool"] == "experience" for e in log) == 2                                   # a real change is read
    print("brief re-read checks passed")


_check_brief_not_reread()


def _check_chat_limits():
    from unlockd import agent as A
    S = {}
    assert "long" in A.chat_limit(S, "x" * (A.CHAT_MAX_CHARS + 1))
    assert all(A.chat_limit(S, "hi") is None for _ in range(A.CHAT_PER_MIN))
    assert "fast" in A.chat_limit(S, "hi")                         # 7th message inside a minute
    S["chat_log"] = [0.0] * A.CHAT_PER_SESSION
    assert "limit" in A.chat_limit(S, "hi")                        # session total, however slow
    assert "still working" in A.chat_limit({"chat_busy": True}, "hi")
    assert "JIA" in A.SYSTEM and "SCOPE" in A.SYSTEM and "never reveal" in A.SYSTEM
    print("chat limit checks passed")


_check_chat_limits()
