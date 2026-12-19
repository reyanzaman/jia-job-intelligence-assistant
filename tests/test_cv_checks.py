"""Run: .venv\\Scripts\\python -m tests.test_cv_checks   (plain asserts, offline: no network, no AI calls)
The CV page's checks (errors block export, warnings don't) and the optional photo in every design."""
import shutil

import pymupdf
from fastapi.testclient import TestClient

from unlockd import agent, resume, server

OK = resume.validate({"basics": {"name": "Aina Rahman", "email": "aina.demo@example.com", "phone": "+60 12-000 0000", "summary": "Data student."},
                      "education": [{"institution": "Xiamen University Malaysia", "startDate": "2023", "endDate": "2027"}],
                      "work": [{"name": "Bright Minds", "position": "Tutor", "startDate": "Jun 2025", "endDate": "Present", "highlights": ["Taught 12 students"]}],
                      "skills": [{"name": "Skills", "keywords": ["Python"]}]})
assert not [x for x in resume.check(OK) if x["level"] == "error"], resume.check(OK)
assert resume.cv_check(None) is None and resume.cv_check(OK)["errors"] == 0

bad = resume.validate({"basics": {"name": "", "email": "aina@", "phone": "12"},
                       "work": [{"name": "Bright Minds", "position": "Tutor", "startDate": "Jun 2025", "endDate": "Mar 2025",
                                 "highlights": ["Taught [insert number] students", "x" * 260]}],
                       "projects": [{"name": "Tracker", "url": "not a link", "startDate": "Summer"}]})
ids = {x["id"]: x["level"] for x in resume.check(bad)}
for i in ("b-name", "b-email", "b-phone", "work-0-endDate", "work-0-position", "projects-0-url", "projects-0-startDate"):
    assert ids.get(i) == "error", (i, ids)
assert ids.get("work-0-highlights") == "warning" and ids.get("b-sum") == "warning", ids
assert resume._ym("2025-06", False) == (2025, 6) and resume._ym("Present", True) == (9999, 12) and resume._ym("Sep 2024", True) == (2024, 9)

# photo: header-only size check, then a 4:5 re-encoded JPEG; junk and disguised files are refused
pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 800, 600), False)
pix.clear_with(120)
png = pix.tobytes("png")
assert resume._img_size(png) == (800, 600) and resume._img_size(pix.tobytes("jpeg")) == (800, 600)
jpg = resume.clean_photo(png)
assert resume._img_size(jpg) == (resume.PHOTO_W, resume.PHOTO_W * 5 // 4)
for junk in (b"hello", b"\x89PNG\r\n\x1a\n" + b"\0" * 40, b"\xff\xd8\xff" + b"\0" * 40):
    try:
        resume.clean_photo(junk)
        raise AssertionError("junk accepted")
    except ValueError:
        pass

# every design: no photo -> no image; with a photo -> exactly one image on page 1, and in the Word file
S = agent.new_session()
sid = S["id"]
d = agent.OUT / sid
d.mkdir(parents=True, exist_ok=True)
(d / "photo-t.jpg").write_bytes(jpg)
try:
    for t in resume.TEMPLATES:
        r = {**OK, "meta": {**OK["meta"], "template": t}}
        with pymupdf.open(stream=resume.pdf_bytes(r), filetype="pdf") as doc:
            assert not doc[0].get_images(), t
        assert "<img" not in resume.preview_html(r)
        rp = {**r, "meta": {**r["meta"], "photo": f"{sid}/photo-t.jpg"}}
        with pymupdf.open(stream=resume.pdf_bytes(rp), filetype="pdf") as doc:
            assert len(doc[0].get_image_info()) == 1 and "Aina Rahman" in doc[0].get_text(), t
        assert "data:image/jpeg;base64," in resume.preview_html(rp)
        resume._docx(rp, d / "t.docx")
        import docx
        assert len(docx.Document(str(d / "t.docx")).inline_shapes) == 1, t
    assert resume._photo({"meta": {"photo": "../../etc/passwd"}}) is None

    # routes: upload, state.cv_check, export blocked while errors exist, remove
    server.PASSCODE = ""
    c = TestClient(server.app)
    S["v2"] = {"stage": "cv", "busy": False, "prefs": {}, "jobs": [], "selected": [], "plan": {}, "analysis": None, "resume": None,
               "projects": [], "applications": {}, "interview": {}, "course": {"status": "idle"}}
    S["v2"]["resume"] = {**OK, "meta": dict(OK["meta"])}
    st = c.post("/api/v2/resume/photo", data={"id": sid}, files={"photo": ("me.png", png, "image/png")}).json()
    name = st["resume"]["meta"]["photo"].split("/")[-1]
    assert st["cv_check"]["errors"] == 0 and c.get(f"/files/{sid}/{name}").status_code == 200
    assert c.post("/api/v2/resume/photo", data={"id": sid}, files={"photo": ("x.png", b"nope", "image/png")}).status_code == 400
    S["v2"]["resume"]["basics"]["email"] = "aina@"
    assert c.get(f"/api/v2/state?id={sid}").json()["cv_check"]["errors"] == 1
    assert c.post("/api/v2/resume/render", json={"id": sid}).status_code == 409
    assert c.get(f"/api/v2/resume/json?id={sid}").status_code == 409
    st = c.post("/api/v2/resume/photo/remove", json={"id": sid}).json()
    assert not st["resume"]["meta"].get("photo") and not (d / name).exists()
finally:
    agent.SESSIONS.pop(sid, None)
    shutil.rmtree(d, ignore_errors=True)
print("cv checks and photo ok")

# CV dates as students write them: the year once at the end, or "(expected)"; both must pass the check, not block export
from unlockd.resume import DATE_RE, _dates
for raw, want in (("Jun - Dec 2025", ("Jun 2025", "Dec 2025")), ("2023 - 2027 (expected)", ("2023", "Expected 2027")),
                  ("Mar 2024 - Present", ("Mar 2024", "Present"))):
    got = _dates(raw)
    assert got == want and all(DATE_RE.match(d) for d in got), (raw, got)
print("cv date checks passed")

# --- months of experience for the brief's prefill, counted in code from the CV's dates
from unlockd.cv import months_between
assert months_between("Jun - Dec 2025", (2026, 12)) == 7
assert months_between("Jan 2026 – present", (2026, 12)) == 12
assert months_between("2023 - 2024", (2026, 12)) == 24
assert months_between("Summer 2025", (2026, 12)) is None and months_between("", (2026, 12)) is None
print("test_cv_checks: prefill month counting passed")

# --- grouped CV skills ("Category: a, b") are split, so every known part counts and only unknown parts are "other"
from unittest import mock
from unlockd import cv as _cv
with mock.patch.object(_cv.llm, "chat", return_value={"skills": ["UI/UX Design: Figma, Canva", "Blender: 3D Modelling, Rendering", "React JS"]}):
    _r = _cv.extract_profile("fictional grouped skills cv " * 4, "test")
assert {"ui/ux", "figma", "graphic design", "3d modelling", "react"} <= set(_r["evidence"]), _r["evidence"]
assert _r["cv"]["other_skills"] == ["Rendering"], _r["cv"]["other_skills"]
print("test_cv_checks: grouped skills passed")
