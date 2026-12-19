"""Run: .venv\\Scripts\\python -m tests.test_prep   (plain asserts, offline: no network, no AI calls)"""
import tempfile
from pathlib import Path

import pymupdf

from unlockd import cv as cvmod
from unlockd.apply import JS_FIELDS, field_value, fill_page
from unlockd.prep import FINAL_STEP, clean_quiz, grade_mcq, milestones_left, prove, starter_files, starter_zip
from unlockd.resume import DEFAULT_META, SHAPE, _clean, body_html, merge_tailored, preview_html, render, validate

# --- a JSON Resume with hostile text
r = _clean({"basics": {"name": "Aina <script>alert(1)</script> & Co", "email": "aina@example.com", "phone": "+60 12-345 6789",
                       "location": {"city": "Sepang"}, "profiles": [{"network": "GitHub", "url": "https://github.com/aina"}]},
            "work": [{"name": "Kedai Data", "position": "Data intern", "startDate": "Jun 2025", "endDate": "Aug 2025",
                      "highlights": ["Cleaned 3 sales datasets in Python <b>fast</b>"]}],
            "education": [{"institution": "XMUM", "studyType": "BSc Computer Science"}],
            "projects": [{"name": "Dashboard", "url": "https://aina.github.io/dash/", "keywords": ["SQL", "Power BI"]}],
            "skills": [{"name": "Skills", "keywords": ["Python", "SQL"]}]}, SHAPE, "resume")
r["meta"] = dict(DEFAULT_META)

# --- validation: round trip, unknown keys dropped, bad types/lengths/meta refused
assert validate(r) == validate(validate(r)) == {**r, "meta": validate(r)["meta"]}
assert "evil" not in validate({**r, "evil": 1}) and validate({**r, "work": [{**r["work"][0], "x": 1}]})["work"][0].get("x") is None
for bad, why in (({**r, "work": "nope"}, "list"), ({**r, "basics": {**r["basics"], "name": "x" * 301}}, "too long"),
                 ({**r, "basics": {**r["basics"], "name": {"a": 1}}}, "text"), ({**r, "meta": {"template": "fancy"}}, "template"),
                 ({**r, "meta": {"accent": "red;}"}}, "colour"), ({**r, "meta": {"size": 40}}, "between"),
                 ({**r, "meta": {"sections": ["work", "hobbies"]}}, "sections")):
    try:
        validate(bad)
        raise AssertionError(f"accepted bad resume ({why})")
    except ValueError as e:
        assert why in str(e), (why, e)
assert validate({**r, "meta": {"ats": 5}}, {"ats": 88})["meta"]["ats"] == 88   # server-only fields can't be set by the user

# --- HTML escapes user text, in every template
for t in ("classic", "modern", "compact", "elegant"):
    rr = {**r, "meta": {**DEFAULT_META, "template": t}}
    h = preview_html(rr)
    assert "<script>" not in h and "&lt;script&gt;" in h and "&lt;b&gt;fast" in h, t
    assert "<table" not in h and "<h2>Experience</h2>" in h, t
assert "<h2>Skills</h2>" not in body_html({**r, "meta": {**DEFAULT_META, "sections": ["work"]}})  # sections honoured

# --- PDF: real, selectable text; the ATS X-ray finds the standard headings; DOCX written too
with tempfile.TemporaryDirectory() as d:
    for t in ("classic", "elegant"):
        files = render({**r, "meta": {**DEFAULT_META, "template": t, "font": "Georgia"}}, Path(d) / f"Resume-{t}")
        with pymupdf.open(Path(d) / files["pdf"]) as doc:
            text = doc[0].get_text()
        assert "Aina <script>alert(1)</script> & Co" in text and "Cleaned 3 sales datasets" in text, text[:300]
        x = cvmod.xray(Path(d) / files["pdf"])
        assert not [i for i in x["issues"] if "heading" in i or "column" in i or "table" in i], x["issues"]
        assert (Path(d) / files["docx"]).stat().st_size > 1000

# --- tailoring maps back into JSON Resume and keeps published links + meta
t = {"summary": "Data student.", "experience": [{"title": "Data intern", "org": "Kedai Data", "dates": "Jun 2025 - Aug 2025",
                                                 "bullets": ["Cleaned sales data in Python"]}],
     "projects": [], "skills": ["SQL", "Python"]}
m = merge_tailored({**r, "meta": {**DEFAULT_META, "template": "modern"}}, t, ["x (mentions aws)"], "js-1")
assert m["basics"]["summary"] == "Data student." and m["work"][0]["startDate"] == "Jun 2025" and m["work"][0]["endDate"] == "Aug 2025"
assert m["projects"][0]["url"] == "https://aina.github.io/dash/" and m["meta"]["template"] == "modern" and m["meta"]["job_id"] == "js-1"

# --- checkpoint quiz: validation and MCQ grading by index, letter or text
q = clean_quiz({"questions": [{"q": f"Q{i}", "kind": "mcq", "options": ["a", "b", "c", "d"], "answer": 2} for i in range(3)] +
                             [{"q": "Explain", "kind": "short", "answer": "model"}]})
assert [x["kind"] for x in q] == ["mcq", "mcq", "mcq", "short"]
assert grade_mcq(q[0], 2) and grade_mcq(q[0], "C)")
assert grade_mcq(q[0], "c") and not grade_mcq(q[0], "a") and grade_mcq(q[0], "2") and not grade_mcq(q[0], "")
try:
    clean_quiz({"questions": [{"q": "x", "kind": "mcq", "options": ["a"], "answer": 3}]})
    raise AssertionError("accepted a broken quiz")
except ValueError:
    pass

# --- evidence upgrades: a checkpoint replaces "you listed it" but never real CV/repo evidence
S = {"profile": {"skills": {"sql": "you listed it", "python": "CV: Python scripts"}}}
prove(S, "SQL", "JIA course checkpoint (score 80)")
prove(S, "Python", "JIA course checkpoint (score 90)")
prove(S, "Power BI", "Published project https://github.com/aina/dash")
assert S["profile"]["skills"] == {"sql": "JIA course checkpoint (score 80)", "python": "CV: Python scripts",
                                  "power bi": "Published project https://github.com/aina/dash"}

# --- project starter: scaffolding only (README plan, folders, stubs with TODOs), never solution code
import io as _io  # noqa: E402
import zipfile as _zip  # noqa: E402

pj = {"title": "Deployed REST API with auth and tests", "template": "rest-api", "skills": ["FastAPI", "pytest"], "brief": "b",
      "steps": [{"title": "Get the data", "detail": "d"}, {"title": "Add auth", "detail": "d"}, FINAL_STEP],
      "data": {"name": "data.gov.my", "url": "https://data.gov.my"}, "accept": ["Returns 401 without a token"], "ideas": ["Add a map"]}
with _zip.ZipFile(_io.BytesIO(starter_zip(pj))) as z:
    names = sorted(z.namelist())
    print("starter zip:", names)
    body = {n: z.read(n).decode() for n in names}
root = "deployed-rest-api-with-auth-and-tests/"
assert {root + f for f in ("README.md", "data/README.md", "src/main.py", "requirements.txt", "tests/test_main.py")} <= set(names)
code = {n: b for n, b in body.items() if n.endswith((".py", ".js", ".sql", ".java"))}
for n, b in code.items():  # every code line is a comment, a docstring, a signature or `pass`: no solution
    lines = [x.strip() for x in b.splitlines() if x.strip() and not x.strip().startswith(("#", '"""', "Run:", "//", "--"))]
    assert all(x in ("def main():", "pass", 'if __name__ == "__main__":', "main()") or x.endswith(".") for x in lines), (n, lines)
assert "TODO 1: Get the data" in body[root + "src/main.py"] and "TODO 3" not in body[root + "src/main.py"]
rd = body[root + "README.md"]
assert "- [ ] **1. Get the data**" in rd and "## Make it yours" in rd and "- Add a map" in rd and "https://data.gov.my" in body[root + "data/README.md"]
assert milestones_left(rd) == 3 and milestones_left(rd.replace("- [ ]", "- [x]")) == 0 and milestones_left("# mine") is None
assert "NOTES.md" in starter_files({**pj, "template": "ux-case"})  # non-code projects get notes per milestone

# --- repo report: graded in code from GitHub's facts; unknowns are left out, never guessed
from unlockd.prep import grade_repo  # noqa: E402

empty = grade_repo({"readme": "", "files": [("src/main.py", 90), ("tests/test_main.py", 55)], "license": False, "found": set(),
                    "commits": [(f"Starter: add {i}", "2026-12-01") for i in range(6)]}, ["Python", "SQL"])
assert empty["grade"] == "F" and empty["score"] < 10 and len(empty["next"]) == 3, empty  # an untouched starter earns nothing
assert {c["key"]: c["note"] for c in empty["criteria"]}["history"] == "0 commits on 0 days"
good = grade_repo({"readme": "# Prices\n![shot](a.png)\n## How to run\n" + "word " * 320 + "\n- [x] one\n- [x] two",
                   "files": [("src/a.py", 900), ("src/b.py", 2000), ("app/c.sql", 700), ("tests/test_a.py", 400), ("tests/test_b.py", 300),
                             (".github/workflows/ci.yml", 300)], "license": True, "found": {"python", "sql"},
                   "commits": [("work", f"2026-12-0{d}") for d in range(1, 6) for _ in range(3)]}, ["Python", "SQL"])
assert good["score"] == 100 and good["grade"] == "A" and good["next"] == [] and len(good["criteria"]) == 8, good
half = grade_repo({"found": {"python"}}, ["Python", "SQL"])  # GitHub unreadable: only the skills criterion counts
assert [c["key"] for c in half["criteria"]] == ["skills"] and half["score"] == 50 and "missing SQL" in half["criteria"][0]["note"]

# --- project handbook: the model words it; code keeps the sources, visual layout, repo tree and CV-line honesty
from unlockd.prep import SOURCES, clean_handbook  # noqa: E402

hp = {"title": "Business dashboard from a public Malaysian dataset", "template": "bi-dashboard", "skills": ["SQL", "Power BI"]}
raw = {"overview": " A  dashboard   of prices. ", "goal": "Shows SQL.", "build": ["KPI tiles", 7, ""],
       "visual": {"kind": "chat", "title": "Prices", "parts": ["CPI", "Food", "Fuel", "Trend"]},
       "stack": [{"name": "Power BI", "why": "visuals"}, {"why": "no name"}],
       "data": {"url": "https://made-up.example/data"}, "data_tip": "Look for CPI.",
       "milestones": [{"title": "Get the data", "tasks": ["Download CPI"], "done_when": "Table loads", "hours": 99},
                      {"title": "Model it", "tasks": ["Join tables"], "done_when": "Query runs", "hours": "two"},
                      {"title": "Chart it", "tasks": [], "done_when": "", "hours": 0}, {"tasks": ["no title"]}],
       "interview": [{"q": "Why Power BI?", "hint": "Name the trade-off"}], "yours": [{"h": "Your town", "d": "Filter to it"}],
       "cv_line": "Built a dashboard with SQL, Power BI and Kubernetes"}
hb = clean_handbook(raw, hp, {"sql", "power bi"})
assert hb["overview"] == "A dashboard of prices." and hb["build"] == ["KPI tiles"] and len(hb["stack"]) == 1
assert [m["hours"] for m in hb["milestones"]] == [12, 3, 1] and hb["hours"] == 16          # clamped; a titleless milestone is dropped
assert hb["visual"]["kind"] == "dashboard"                                                  # code picks the layout, not the model
assert {s["url"] for s in hb["sources"]} <= {u for _, u, _ in SOURCES.values()} and "made-up" not in str(hb)  # vetted sources only
assert "Kubernetes" not in hb["cv_line"] and hb["cv_line"].startswith("Built business dashboard")  # no invented skills
assert {r["path"] for r in hb["repo"]} == set(starter_files(hp))                            # the tree matches the starter
for bad in ({"overview": "x", "milestones": raw["milestones"][:2]}, {"milestones": raw["milestones"]}, []):
    try:
        clean_handbook(bad, hp, set())
        raise AssertionError(f"accepted {bad}")
    except ValueError:
        pass
draft = clean_handbook({k: raw[k] for k in ("overview", "build", "stack")}, hp, set(), partial=True)  # part 1 of 2: no milestones yet
assert draft["overview"] and draft["milestones"] == [] and draft["repo"]                    # code's parts are there already

# --- the handbook PDF: A4, every section, the Unlock numbers from code
import pymupdf  # noqa: E402
from unlockd.prep import handbook_pdf  # noqa: E402

hb.pop("cv_line")
pdf = handbook_pdf({**hp, "handbook": hb, "unlock": {"total": 50, "now": 27, "after": 27, "gained": 0, "new_skills": [], "proves": ["SQL"]}})
with pymupdf.open(stream=pdf, filetype="pdf") as d:
    text = "".join(pg.get_text() for pg in d)
    assert round(d[0].rect.width) == 595 and "Get the data" in text and "Done when" in text and "27" in text and "opens no new" in text

# --- form-field heuristics
data = {"name": "Aina Rahman", "first": "Aina", "last": "Rahman", "email": "aina@example.com", "phone": "+60 12", "why": "Because",
        "cover_letter": "Dear team", "linkedin": "https://linkedin.com/in/aina", "work_rights": "Yes", "work_rights_yn": "Yes",
        "sponsor": "No", "sponsor_yn": "No", "cv_file": "C:/cv.pdf", "start": "2027-03", "salary": "Negotiable"}
for label, kind, key in (("First Name | | first_name | ", "text", "first"), ("Last name*", "text", "last"),
                         ("Full name", "text", "name"), ("Email address", "email", "email"), ("Mobile number", "tel", "phone"),
                         ("LinkedIn Profile", "url", "linkedin"), ("Cover letter", "textarea", "cover_letter"),
                         ("Why do you want to work here?", "textarea", "why"), ("Resume/CV", "file", "cv_file"),
                         ("Will you require visa sponsorship?", "select", "sponsor"),
                         ("Are you authorised to work in Malaysia?", "select", "work_rights"), ("Earliest start date", "text", "start")):
    got = field_value(label, kind, data)
    assert got and got[0] == key, (label, got)
assert field_value("Company name", "text", data) is None and field_value("Password", "password", data) is None
assert field_value("Cover letter (upload)", "file", data) is None and field_value("I agree", "checkbox", data) is None
assert field_value("Are you authorised to work in Malaysia?", "select", data)[1] == "Yes"

# --- the same heuristics on a real page, when Playwright is installed (local file, nothing leaves the machine)
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None
    print("playwright not installed: skipped the browser form check")
if sync_playwright:
    form = """<html><body><h1>Apply</h1><form onsubmit="document.title='SUBMITTED';return false">
      <label for=fn>First name</label><input id=fn name=first_name required>
      <label>Last name <input name=last></label>
      <input type=email name=email placeholder="Email">
      <input name=phone aria-label="Phone number">
      <label for=c>Cover letter</label><textarea id=c></textarea>
      <label for=s>Do you need sponsorship?</label><select id=s><option>Select</option><option>Yes</option><option>No</option></select>
      <label for=cv>Resume</label><input type=file id=cv>
      <label><input type=checkbox name=consent> I agree</label>
      <button type=submit>Submit application</button></form></body></html>"""
    with tempfile.TemporaryDirectory() as d:
        page_file, pdf = Path(d) / "form.html", Path(d) / "cv.pdf"
        page_file.write_text(form, encoding="utf-8")
        doc = pymupdf.open()
        doc.new_page().insert_text((72, 72), "CV")
        doc.save(pdf)
        logs, shots = [], []
        with sync_playwright() as pw:
            b = pw.chromium.launch(headless=True)
            page = b.new_page()
            page.goto(page_file.as_uri())
            assert len(page.evaluate(JS_FIELDS)) == 8
            res = fill_page(page, {**data, "cv_file": str(pdf)}, shots.append, logs.append)
            assert res["status"] == "awaiting_approval" and res["filled"] == 7, (res, logs)
            assert page.input_value("#fn") == "Aina" and page.input_value("[name=last]") == "Rahman"
            assert page.input_value("#c") == "Dear team" and page.input_value("#s") == "No"
            assert page.evaluate("document.getElementById('cv').files.length") == 1
            assert not page.is_checked("[name=consent]") and page.title() != "SUBMITTED"   # consent and submit stay with the user
            assert "Submit application" in logs[-1]
            b.close()

# --- classroom: the cast; auto-fill's browser errors; projects
from unlockd import classroom  # noqa: E402
from unlockd.apply import FIX_BROWSER, fill_error  # noqa: E402
from unlockd.skills import PROJECTS  # noqa: E402
from unlockd.v2 import project_for  # noqa: E402

S = {"v2": {"prefs": {"location": {"label": "Sepang, Selangor, Malaysia", "country": "Malaysia"}}}, "profile": {}}
cast, ppl = classroom.pick_cast(S)  # more cast checks: tests/test_people.py
assert set(cast) == {"maya", "arif", "lin", "sam"} and len(set(cast.values())) == 4 and all(ppl[k]["name"] == n for k, n in cast.items())
assert "playwright install chromium" in FIX_BROWSER and fill_error(Exception("BrowserType.launch: Executable doesn't exist")) == FIX_BROWSER
assert "Traceback" not in fill_error(TimeoutError("Timeout 45000ms exceeded")) and "yourself" in fill_error(RuntimeError("x"))

# --- projects: gaps pick the closing project; no gaps still pick a showcase for the jobs' skills
assert project_for({"power bi"})["id"] == "bi-dashboard"
assert project_for(set(), {"react", "typescript"})["id"] == "fullstack" and project_for(set(), set()) is None
assert all(project_for(set(), set(p["skills"])) for p in PROJECTS)

print("test_prep: all checks passed")
