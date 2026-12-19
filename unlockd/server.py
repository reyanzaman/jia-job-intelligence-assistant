"""Web server.  Run:  .venv\\Scripts\\python -m uvicorn unlockd.server:app --port 8000"""
import os
import secrets
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()  # before importing modules that read settings

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile  # noqa: E402
from fastapi.responses import FileResponse, HTMLResponse, Response  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from . import agent, llm  # noqa: E402

@asynccontextmanager
async def _life(_app):
    """Sessions survive a restart (data/sessions). Started here, not on import, so tests never write there."""
    threading.Thread(target=agent.autosave, daemon=True).start()
    yield
    agent.save_all()


app = FastAPI(title="Unlockd", lifespan=_life)
STATIC = Path(__file__).parent / "static"
UPLOADS = agent.OUT.parent / "uploads"
PASSCODE = "" if os.getenv("JIA_OPEN") else os.getenv("DEMO_PASSCODE", "")  # JIA_OPEN: the owner turned the passcode off (data/open-demo)
if os.getenv("JIA_PUBLIC") and not PASSCODE:  # the owner's choice: runs open, but say loudly that anyone can spend the keys
    print("WARNING: no DEMO_PASSCODE set, so anyone with the link can use JIA on your API keys. "
          "The spending caps (SPEND_CAP_USD, SESSION_CAP_USD) still apply.", flush=True)
ALLOWED = {".pdf", ".docx", ".png", ".jpg", ".jpeg", ".webp"}


@app.get("/healthz")
def healthz():
    return {"ok": True}


def _pass(passcode: str | None) -> None:
    if PASSCODE and not secrets.compare_digest(passcode or "", PASSCODE):
        raise HTTPException(401, "Wrong passcode")


def _session(sid: str, passcode: str | None) -> dict:
    _pass(passcode)
    S = agent.load(sid)  # memory, else the saved copy on disk
    if not S:
        raise HTTPException(404, "Session expired, please reload the page")
    return S


def _run(S: dict, text: str, keep_live: bool = False) -> dict:
    try:
        return agent.turn(S, text, keep_live=keep_live)
    except Exception as e:  # the model API failing must not crash the demo
        return {"reply": f"I hit a problem talking to the AI service ({type(e).__name__}). Please try again.",
                "trace": S["live"] + [{"tool": "error", "label": "AI service error", "state": "error",
                                       "blocked": False, "error": str(e)[:200], "summary": str(e)[:120]}],
                "cards": [], "state": agent.state(S)}


@app.get("/", response_class=HTMLResponse)
def index():
    return (STATIC / "index.html").read_text(encoding="utf-8")


@app.post("/api/session")
def session(x_passcode: str | None = Header(None)):
    _pass(x_passcode)
    S = agent.new_session()  # no AI call here: the brief form comes first
    return {"id": S["id"], "state": agent.state(S)}


@app.get("/api/v2/sessions")
def saved_sessions(ids: str = "", x_passcode: str | None = Header(None)):
    """A short summary of each saved session the browser names. Listed by id only: the app is public, so no one
    can list sessions they didn't start."""
    _pass(x_passcode)
    out = []
    for sid in dict.fromkeys(ids.split(",")[:30]):
        S = agent.load(sid.strip())
        if not S:
            continue
        v, p = S.get("v2") or {}, S["profile"]
        out.append({"id": S["id"], "name": v2._natural((p.get("cv") or {}).get("name") or ""), "stage": v.get("stage", "brief"),
                    "role": ((v.get("prefs") or {}).get("roles") or [p.get("target_role") or ""])[0] or "",
                    "jobs": len(v.get("jobs") or []), "updated": agent.updated(S["id"])})
    return {"sessions": out}


class Sid(BaseModel):
    id: str


@app.post("/api/v2/sessions/delete")
def delete_session(b: Sid, x_passcode: str | None = Header(None)):
    _pass(x_passcode)
    agent.forget(b.id)
    return {"ok": True}


class Msg(BaseModel):
    id: str
    message: str


@app.post("/api/chat")
def chat(m: Msg, x_passcode: str | None = Header(None)):
    S = _session(m.id, x_passcode)
    stop = agent.chat_limit(S, m.message)
    return {"reply": stop, "trace": [], "cards": [], "state": agent.state(S)} if stop else _run(S, m.message)


@app.post("/api/upload")
def upload(id: str = Form(...), kind: str = Form("CV"), file: UploadFile = File(...), x_passcode: str | None = Header(None)):
    S = _session(id, x_passcode)
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED:
        raise HTTPException(400, "Please upload a PDF, DOCX or image file")
    data = file.file.read(8_000_001)
    if len(data) > 8_000_000:
        raise HTTPException(400, "File is too large (max 8 MB)")
    d = UPLOADS / id
    d.mkdir(parents=True, exist_ok=True)
    path = d / f"{'linkedin' if kind == 'LinkedIn' else 'cv'}-{secrets.token_hex(4)}{ext}"
    path.write_bytes(data)
    S["live"], S["cards"] = [], []
    live = agent.step(S, "read_cv")
    try:
        note = agent.add_cv(S, path, "LinkedIn profile" if kind == "LinkedIn" else "CV")
        live.update(state="done", summary=note.split(", read via ")[-1].split(".")[0] if "read via" in note else "Read")
    except Exception as e:
        note = f"[I tried to upload {file.filename} but it couldn't be read: {e}]"
        live.update(state="error", error=str(e)[:120], summary="Couldn't read the file")
    return _run(S, note, keep_live=True)


def _save_upload(S: dict, f: UploadFile, prefix: str) -> Path:
    ext = Path(f.filename or "").suffix.lower()
    if ext not in ALLOWED:
        raise HTTPException(400, f"{f.filename}: please use a PDF, DOCX or image file")
    data = f.file.read(8_000_001)
    if len(data) > 8_000_000:
        raise HTTPException(400, f"{f.filename} is too large (max 8 MB)")
    d = UPLOADS / S["id"]
    d.mkdir(parents=True, exist_ok=True)
    path = d / f"{prefix}-{secrets.token_hex(4)}{ext}"
    path.write_bytes(data)
    return path


@app.post("/api/mission")
def mission(id: str = Form(...), role: str = Form(""), location: str = Form(...), radius_km: float = Form(...),
            remote_ok: bool = Form(True), start: str = Form(...), work_status: str = Form(...),
            skills: str = Form(""), projects: str = Form(""), github: str = Form(""), prepare_n: int = Form(0),
            name: str = Form(""), email: str = Form(""), phone: str = Form(""), education: str = Form(""),
            cv: UploadFile | None = File(None), linkedin: UploadFile | None = File(None),
            x_passcode: str | None = Header(None)):
    """Step 1 of a mission: take the brief, read the documents, and return the skills found for the student to check."""
    S = _session(id, x_passcode)
    if not (location.strip() and start.strip()) or not 1 <= radius_km <= 500:
        raise HTTPException(400, "Please fill in where you travel from, how far, and when you can start")
    if work_status not in ("Malaysian citizen/PR", "International student"):
        raise HTTPException(400, "Please choose your work status")
    S["live"] = []
    p = S["profile"]
    p.update(target_role=role.strip()[:120], location=location.strip()[:120], radius_km=radius_km, remote_ok=remote_ok,
             start_date=start.strip()[:60], work_status=work_status, confirmed=False)
    S["auto_prepare"] = max(0, min(prepare_n, 5))  # the student's tick box: permission to prepare several packs
    for f, kind in ((cv, "CV"), (linkedin, "LinkedIn profile")):
        if f and f.filename:
            live = agent.step(S, "read_cv")
            live["label"] = f"Reading your {kind}"
            try:
                note = agent.add_cv(S, _save_upload(S, f, "cv" if kind == "CV" else "linkedin"), kind)
                live.update(state="done", summary=note.split(", read via ")[-1].split(".")[0] if "read via" in note else "Read")
            except HTTPException:
                raise
            except Exception as e:
                live.update(state="error", error=str(e)[:120], summary="Couldn't read this file")
    typed = [{"skill": s.strip(), "evidence": "you listed it"} for s in skills.split(",") if s.strip()]
    agent.t_update_profile(S, skills=typed, projects=[x.strip() for x in projects.splitlines() if x.strip()])
    if not p["cv"]:  # no CV uploaded: build the CV from what the student typed
        agent.manual_cv(S, name.strip(), email.strip(), phone.strip(), education.strip())
    if github.strip():
        live = agent.step(S, "review_repo")
        r = agent.t_review_repo(S, url=github.strip())
        live.update(state="error" if r.get("error") else "done", summary=r.get("error") or
                    f"Found {', '.join(r['skills_found'][:6]) or 'no known skills'}")
    if not p["skills"]:
        raise HTTPException(400, "JIA couldn't find any skills. Add a CV, or type a few skills you've used.")
    picked = None
    if not p["target_role"]:  # left blank: JIA picks the type where the student already qualifies most
        picked = agent.pick_role(S)
        if not picked["role"]:
            raise HTTPException(400, "JIA couldn't pick an internship type from your skills. Please choose one.")
        p["target_role"] = picked["role"]
    S.pop("fresh", None)  # fetch today's listings while the student checks the skills JIA found
    S["refresher"] = threading.Thread(target=agent.refresh_live, args=(S,), daemon=True)
    S["refresher"].start()
    return {"skills": [{"skill": agent.nice(k), "key": k, "evidence": v} for k, v in sorted(p["skills"].items())],
            "steps": S["live"], "state": agent.state(S), "role": p["target_role"], "role_picked": picked}


class Launch(BaseModel):
    id: str
    remove: list[str] = []


@app.post("/api/launch")
def launch(l: Launch, x_passcode: str | None = Header(None)):
    """Step 2: the student checked the skills. Confirm (only here, by their click) and run the mission."""
    S = _session(l.id, x_passcode)
    for k in l.remove:
        S["profile"]["skills"].pop(k, None)
    if agent.missing(S["profile"]):
        raise HTTPException(400, "Some details are still missing")
    S["profile"]["confirmed"] = True
    try:
        return agent.run_mission(S)
    except Exception as e:  # never crash the demo
        return {"reply": f"Something went wrong during the search ({type(e).__name__}). Please try again.",
                "trace": S["live"], "cards": S["cards"], "state": agent.state(S)}


@app.post("/api/followup")
def followup(l: Launch, x_passcode: str | None = Header(None)):
    """Step 3, unasked: right after the mission JIA prepares the project plan and an interview cheat sheet."""
    S = _session(l.id, x_passcode)
    if not S["profile"]["confirmed"] or not S.get("next"):
        return {"reply": "", "trace": [], "cards": [], "state": agent.state(S)}
    try:
        return agent.followup(S)
    except Exception:  # extra help only: a failure here must never disturb the mission results
        return {"reply": "", "trace": S["live"], "cards": [], "state": agent.state(S)}


@app.get("/api/progress")
def progress(id: str, x_passcode: str | None = Header(None)):
    S = _session(id, x_passcode)
    return {"steps": S["live"], "cards": S["cards"]}  # cards stream in as each tool finishes


class Status(BaseModel):
    id: str
    job_id: str = ""
    status: str = ""


@app.post("/api/confirm")
def confirm(s: Status, x_passcode: str | None = Header(None)):
    S = _session(s.id, x_passcode)
    if agent.missing(S["profile"]):
        raise HTTPException(400, "Some details are still missing")
    S["profile"]["confirmed"] = True  # the only place confirmation can happen: the student's own click
    return _run(S, "[I tapped Confirm: my profile is correct.]")


@app.post("/api/status")
def status(s: Status, x_passcode: str | None = Header(None)):
    S = _session(s.id, x_passcode)
    if s.job_id in S["applications"] and s.status in {"prepared", "submitted", "interview", "offer", "rejected"}:
        S["applications"][s.job_id]["status"] = s.status
    return {"state": agent.state(S)}


class Speak(BaseModel):
    id: str
    text: str
    voice: str = ""
    style: str = ""  # how to say it, e.g. "hesitant, soft" for a shy candidate (OpenAI voices only)


@app.post("/api/tts")
def tts(s: Speak, x_passcode: str | None = Header(None)):
    _session(s.id, x_passcode)
    text = llm.speech_text(s.text)
    if not text:
        raise HTTPException(400, "Nothing to say")
    try:
        return Response(llm.tts(text, s.id, s.voice, s.style.strip()[:200]), media_type="audio/wav")
    except Exception as e:  # 204, not an error: the page quietly uses the device's own voice instead
        return Response(status_code=204, headers={"X-Voice-Fallback": type(e).__name__})


@app.get("/api/info")
def info():
    """Which model and voice are live: shown in the page footer for the competition's tool disclosure."""
    return {"provider": llm.PROVIDER, "model": llm.MODEL, "voice": llm.TTS_PROVIDER, "voice_ready": llm.voice_ready(),
            "voices": llm.VOICES if llm.TTS_PROVIDER in ("gemini", "openai") else {}, "default_voice": llm.TTS_VOICE if llm.TTS_PROVIDER == "gemini" else "Sulafat"}


from . import v2  # noqa: E402  (after _session/_save_upload, which v2 imports lazily)
app.include_router(v2.router)
from . import agui  # noqa: E402  AG-UI endpoint for CopilotKit (Ask JIA chat)
app.include_router(agui.router)
from . import arena  # noqa: E402  competitive interview
app.include_router(arena.router)
try:
    from . import prep  # noqa: E402  course, projects, resume and apply routes
    app.include_router(prep.router)
    from . import verify  # noqa: E402  skill check (quiz graded in code)
    app.include_router(verify.router)
except ImportError as e:
    print("prep routes not loaded:", e)

DEMO = Path(__file__).resolve().parent.parent / "demo"


@app.get("/demo/{name}")
def demo_file(name: str):
    """The fictional sample CVs, so judges can try JIA without uploading anyone's real data."""
    f = DEMO / name
    if f.parent != DEMO or f.suffix.lower() not in {".pdf", ".png"} or not f.is_file():
        raise HTTPException(404)
    return FileResponse(f)


@app.get("/files/{sid}/{name}")
def files(sid: str, name: str):
    S = agent.load(sid)
    if not S or name not in S["files"]:  # only files generated for this session
        raise HTTPException(404)
    return FileResponse(agent.OUT / sid / name, filename=name)
