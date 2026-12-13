"""Run: .venv\\Scripts\\python -m tests.test_xray   (plain asserts, offline: no network, no AI calls)
The ATS X-ray: a two-column PDF scores lower than Jia's one-column render of the same content, and the route
handles a missing original, a typed-only profile and a photo."""
import shutil
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from unlockd import agent, jobs as jobsdb, server
from unlockd.cv import xray_detail
from unlockd.resume import DEFAULT_META, render, validate

DEMO = Path(__file__).resolve().parent.parent / "demo"
TWO_COL = DEMO / "aina_demo_cv_two_column.pdf"
SKILLS = {"python", "sql", "tableau"}

# Jia's one-column CV with the same (fictional) content as the two-column demo
R = validate({"basics": {"name": "Aina Rahman", "label": "Software Engineering student, Year 2", "email": "aina.demo@example.com",
                         "phone": "+60 12-000 0000", "location": {"city": "Sepang, Selangor"}},
              "education": [{"institution": "Xiamen University Malaysia", "studyType": "BSc (Hons)", "area": "Software Engineering",
                             "startDate": "2024", "endDate": "2028", "score": "3.52"}],
              "projects": [{"name": "Campus Shuttle Tracker", "highlights": ["Flask web app showing live shuttle times, built with Python, Flask and SQLite, used by 40 students"]},
                           {"name": "Library Seat Finder", "highlights": ["HTML/CSS/JavaScript page that shows free study seats"]}],
              "work": [{"name": "Bright Minds Tuition Centre", "position": "Part-time Tutor", "startDate": "2025",
                        "highlights": ["Taught Year 9 maths and basic Excel to 12 students each week"]}],
              "skills": [{"name": "Skills", "keywords": ["Python", "SQL", "Flask", "HTML / CSS", "Git", "Excel"]}],
              "languages": [{"language": "English"}, {"language": "Bahasa Malaysia"}]})

with tempfile.TemporaryDirectory() as d:
    files = render({**R, "meta": dict(DEFAULT_META)}, Path(d) / "Resume")
    after = xray_detail(Path(d) / files["pdf"], SKILLS)
before = xray_detail(TWO_COL, SKILLS)

# --- the two-column original reads garbled; Jia's CV reads clean
assert before["layout"]["columns"] and before["order"] == "across" and before["layout"]["merged"] >= 5, before["layout"]
assert any(l["mixed"] and l["seams"] for l in before["lines"])
assert any(s[2] == "lost" for l in before["lines"] for s in l["spans"])               # a heading glued to the other column
assert {s["name"] for s in before["sections"] if s["line"] is None} >= {"Education", "Skills"}
assert any(x["what"] == "Two columns" and x["points"] == 15 and "mixed up" in x["why"] for x in before["lost"]), before["lost"]
assert not after["layout"]["columns"] and not any(l["mixed"] for l in after["lines"])
assert all(s["line"] is not None for s in after["sections"]) and after["contact"]["email"] is not None
assert after["score"] >= 90 and before["score"] < after["score"] - 20, (before["score"], after["score"])
assert before["score"] == 100 - sum(x["points"] for x in before["lost"])               # every point lost has a reason
assert after["keywords"]["matched"] == ["python", "sql"] and after["keywords"]["missing"] == ["tableau"]
assert any(s[2] == "kw" for l in after["lines"] for s in l["spans"])
for x in (before, after):                                                             # highlights never overlap or overrun
    for l in x["lines"]:
        ends = [0] + [e for _, e, _ in l["spans"]]
        assert all(s >= ends[i] and e <= len(l["t"]) for i, (s, e, _) in enumerate(l["spans"])), l

# --- the route, through FastAPI, with a fictional session
server.PASSCODE = ""
c = TestClient(server.app)
S = agent.new_session()
S["profile"]["skills"] = {"python": "CV", "sql": "CV"}
S["profile"]["cv"] = {"name": "Aina Rahman", "email": "aina.demo@example.com", "phone": "+60 12-000 0000",
                      "education": [{"school": "Xiamen University Malaysia", "degree": "BSc (Hons) Software Engineering", "dates": "2024 - 2028"}],
                      "experience": [{"title": "Part-time Tutor", "org": "Bright Minds", "dates": "2025", "bullets": ["Taught maths to 12 students"]}],
                      "projects": [{"name": "Campus Shuttle Tracker", "bullets": ["Flask app in Python"]}], "skills": ["Python", "SQL"]}
row = jobsdb.db().execute("select id from jobs limit 1").fetchone()
jid = row["id"] if row else ""
S["v2"] = {"stage": "cv", "prefs": {}, "jobs": [], "selected": [jid] if jid else [], "plan": {}, "analysis": None, "resume": None,
           "projects": [], "applications": {}, "interview": {}, "course": {"status": "idle"}}
sid = S["id"]
try:
    # no CV at all: Jia's side only, and the reason
    x = c.get(f"/api/v2/resume/xray?id={sid}").json()
    assert x["before"] is None and "didn't upload" in x["before_reason"] and x["after"]["score"] > 0 and x["delta"] is None, x
    assert (x["job"] or {}).get("id", "") == jid
    # typed experience only
    S["profile"]["cv"]["experience"][0]["typed"] = True
    assert "typed your experience" in c.get(f"/api/v2/resume/xray?id={sid}").json()["before_reason"]
    # the uploaded two-column original: before vs after, with a positive delta, cached by content
    up = agent.OUT / sid / "cv-test.pdf"
    up.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(TWO_COL, up)
    S["original_xray"] = {"ats_score": 85, "path": str(up)}
    x = c.get(f"/api/v2/resume/xray?id={sid}&job_id={jid}").json()
    assert x["before"]["layout"]["columns"] and x["delta"] > 15 and x["after"]["score"] > x["before"]["score"], x["delta"]
    assert c.get(f"/api/v2/resume/xray?id={sid}&job_id={jid}").json() == x                 # cache hit, same answer
    # a photo: no text for an ATS, an honest note, OCR kept for reference
    up = agent.OUT / sid / "cv-test.png"
    shutil.copy(DEMO / "aina_demo_cv_photo.png", up)
    S["original_xray"] = {"ats_score": 5, "path": str(up)}
    b = c.get(f"/api/v2/resume/xray?id={sid}").json()["before"]
    assert b["kind"] == "image" and b["score"] < 10 and not b["lines"] and "OCR" in b["note"], b["score"]
    # the original file is gone (a restart)
    S["original_xray"] = {"ats_score": 5, "path": str(agent.OUT / sid / "missing.pdf")}
    assert "no longer on the server" in c.get(f"/api/v2/resume/xray?id={sid}").json()["before_reason"]
    assert c.get("/api/v2/resume/xray?id=nope").status_code == 404
finally:
    agent.SESSIONS.pop(sid, None)
    shutil.rmtree(agent.OUT / sid, ignore_errors=True)
print("xray ok", before["score"], "->", after["score"])
