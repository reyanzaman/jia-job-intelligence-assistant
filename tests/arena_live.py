"""Live check of the competitive interview against a running server (fictional student Aina; spends ~2 US cents).
Run:  .venv\\Scripts\\python tests\\arena_live.py   (server on :8000; JIA_API and JIA_PASSCODE override)"""
import json
import os
import time

import httpx

B = os.getenv("JIA_API", "http://localhost:8000")
c = httpx.Client(base_url=B, timeout=180, headers={"X-Passcode": os.getenv("JIA_PASSCODE", "")})


def call(method, url, retries=4, **kw):
    for i in range(retries):
        r = c.request(method, url, **kw)
        if r.status_code != 503:
            r.raise_for_status()
            return r.json()
        print("  busy, retrying:", r.json()["detail"])
        time.sleep(15)
    raise SystemExit("AI service stayed busy")


sid = call("POST", "/api/session")["id"]
prefs = {"location": "XMUM, Sepang", "radius_km": 40, "countries": ["Malaysia"], "work_rights": ["Malaysia"],
         "roles": ["Data analyst"], "job_type": "internship"}
with open("demo/aina_demo_cv_two_column.pdf", "rb") as f:
    call("POST", "/api/v2/brief", data={"id": sid, "prefs": json.dumps(prefs), "skills": "Python, SQL, Excel, pandas"}, files={"cv": f})
call("POST", "/api/v2/search", json={"id": sid})
while call("GET", f"/api/v2/state?id={sid}")["busy"]:
    time.sleep(2)
job = call("GET", f"/api/v2/state?id={sid}")["jobs"][0]
print("job:", job["title"], "@", job["company"], "chance", job["chance"])
a = call("POST", "/api/v2/arena/start", json={"id": sid, "job_id": job["id"]})["arena"]
print("interviewer:", a["interviewer"]["name"], "|", a["interviewer"]["title"], "| ~", a["est_minutes"], "min")
print("rivals:", [(x["name"], x["persona"]["vibe"], x["voice"]) for x in a["candidates"][1:]])
answers = [
    "For my final-year project I had two weeks to learn pandas. I built small notebooks each day and cleaned a 2,000-row "
    "survey dataset; the dashboard I built was used by my lecturer in class.",
    "I would keep the logic in small tested functions, validate every input, log failures with enough context to "
    "reproduce them, and add an alert so problems are caught the same day.",
    "I'd reproduce the failure with logs first, find the pattern, then explain to the business team in plain words "
    "what is happening, the workaround, and when the fix will be ready.",
    "The team works on real business problems close to my campus, and this internship lets me grow from data "
    "analysis into the work this role describes.",
]
for q, ans in zip(a["questions"], answers):
    d = call("POST", "/api/v2/arena/answer", json={"id": sid, "answer": ans, "seconds": 24, "spoken": True})
    if d.get("probe"):  # the strict interviewer cut in: add to the answer and send it again
        print("  interviewer:", d["probe"])
        ans += " I personally wrote the cleaning script, and it cut the manual work from two days to two hours."
        d = call("POST", "/api/v2/arena/answer", json={"id": sid, "answer": ans, "seconds": 30, "spoken": True, "probed": True})
    a = d["arena"]
    rnd = a["rounds"][-1]
    print(f"  Q{len(a['rounds'])} rivals:", {k: v[:70] for k, v in rnd["answers"].items() if k != "user"}, "| probes:", list(rnd["probes"]))
    if len(a["rounds"]) == 1:  # question a rival once: the exchange joins their transcript
        k = a["candidates"][1]["key"]
        a = call("POST", "/api/v2/arena/ask", json={"id": sid, "key": k, "question": "What exactly was your own part in that project?"})["arena"]
        print("  asked", k, "->", a["rounds"][-1]["asks"][0]["a"][:120])
a = call("POST", "/api/v2/arena/judge", json={"id": sid})["arena"]
r = a["result"]
print("winner:", r["winner"], "| you won:", r["you_won"], "| your rank:", r["rank"])
print("market:", r["market_note"])
for b in r["board"]:
    print(f"  {b['name']:<10} {b['total']:5}", [x["score"] for x in b["criteria"]], "|", b["weakness"][:90])
print("why:", r["why"][0])
st = call("GET", f"/api/v2/state?id={sid}")
print("interview stored:", st["interview"], "| chance now:", next(j["chance"] for j in st["jobs"] if j["id"] == job["id"]))
assert r["board"] and r["rank"] >= 1 and st["interview"][job["id"]]["mode"] == "competitive"
print("arena live check passed")
