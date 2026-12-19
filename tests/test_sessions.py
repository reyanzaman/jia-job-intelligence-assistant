"""Run: .venv\\Scripts\\python -m tests.test_sessions   (plain asserts, offline: saved sessions survive a restart)"""
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from unlockd import agent, server

agent.SAVED = Path(tempfile.mkdtemp())  # never touch data/sessions
server.PASSCODE = ""
c = TestClient(server.app)  # not a context manager: no startup event, so no autosave thread

# --- save -> clear memory -> load: sets, bytes and the session's work come back; mid-run work comes back settled
sid = c.post("/api/session").json()["id"]
c.get("/api/v2/state", params={"id": sid})  # adds S["v2"]
S = agent.SESSIONS[sid]
S["files"].add("cv.pdf")
S["sample_pdf"] = b"%PDF-1.7 fake"
S["refresher"] = object()  # threads and the like are dropped, not a reason to fail
S["profile"]["cv"] = {"name": "AINA RAHMAN"}
v = S["v2"]
v.update(stage="search", busy=True, jobs_running=1, jobs=[{"id": "j1"}])
v["course"].update(status="running", progress=40)
v["applications"]["j1"] = {"status": "draft", "cover_letter": "", "log": ["Queued"]}
v["applications"]["j2"] = {"status": "submitted", "cover_letter": "Dear team"}
v["projects"] = [{"id": "p1", "writing": True, "status": "building"}]
S["log"] = [{"tool": "ai", "state": "running", "t0": 1.0}, {"tool": "match", "state": "done", "t0": 1.0}]
assert agent.save(S) and not agent.save(S)  # second save: nothing changed, nothing written
assert (agent.SAVED / f"{sid}.json").is_file() and not list(agent.SAVED.glob("*.tmp"))

agent.SESSIONS.clear()  # the server restarted
L = agent.load(sid)
assert L is not None and L is agent.load(sid)  # one shared dict
assert L["files"] == {"cv.pdf"} and L["sample_pdf"] == b"%PDF-1.7 fake" and L["refresher"] is None
v = L["v2"]
assert v["course"]["status"] == "failed" and v["course"]["message"] == agent.RESTARTED
assert v["busy"] is False and v["jobs_running"] == 0 and v["stage"] == "jobs"  # a search cut short lands on the board
assert v["applications"]["j1"]["status"] == "failed" and v["applications"]["j2"]["status"] == "submitted"
assert v["projects"][0]["writing"] is False and v["projects"][0]["status"] == "building"
assert [e["state"] for e in L["log"]] == ["error", "done"]
assert c.get("/api/v2/state", params={"id": sid}).json()["course"]["status"] == "failed"  # routes load it too

# --- the list names only the ids it is given; unknown and malformed ids are skipped; delete removes the file
other = c.post("/api/session").json()["id"]
r = c.get("/api/v2/sessions", params={"ids": f"{sid},nope,../../etc,{sid}"}).json()["sessions"]
assert [x["id"] for x in r] == [sid] and r[0]["name"] == "Aina Rahman" and r[0]["jobs"] == 1 and r[0]["stage"] == "jobs"
assert other not in {x["id"] for x in r}
assert agent.load("../../etc/passwd") is None and agent.load("") is None
c.post("/api/v2/sessions/delete", json={"id": sid})
assert not (agent.SAVED / f"{sid}.json").exists() and agent.load(sid) is None
assert c.get("/api/v2/state", params={"id": sid}).status_code == 404

# --- passcode on: the list and delete need it like every other route
server.PASSCODE = "pw"
assert c.get("/api/v2/sessions", params={"ids": other}).status_code == 401
assert c.post("/api/v2/sessions/delete", json={"id": other}).status_code == 401
assert c.get("/api/v2/sessions", params={"ids": other}, headers={"X-Passcode": "pw"}).status_code == 200
server.PASSCODE = ""
print("test_sessions: all passed")
