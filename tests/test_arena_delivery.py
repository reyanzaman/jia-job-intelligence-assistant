"""Offline checks of the arena's code-decided performance draws and code-measured delivery scoring (no API calls).
Run: .venv\\Scripts\\python -W ignore -m tests.test_arena_delivery"""
import collections
import random

from unlockd import arena as A

# --- delivery signals: fillers, hedges, STAR, specifics, length, pace
clean = ("When I was interning at a logistics firm in Shah Alam, I had to fix a weekly sales report that never matched finance. "
         "I wrote a SQL check in Python that found duplicate orders, and I rebuilt the Power BI dashboard on top of it. "
         "In the end the mismatch went from 8 percent to under 1 percent, and the report took two hours instead of two days. "
         "My manager kept the check in the monthly close, and I documented it so the next intern could run it alone.")
messy = ("Um, so, uh, I think I sort of maybe helped with, like, the report thing? Um, we basically, uh, kind of fixed it, "
         "I guess. It was, um, okay I think.")
dc, dm = A.delivery(clean, 50, True), A.delivery(messy, 20, True)
assert dc["fillers"] == 0 and dm["fillers"] >= 8, (dc["fillers"], dm["fillers"])
assert dm["hedges"] >= 4 and set(dc["star"]) == {"situation", "task", "action", "result"}, (dm["hedges"], dc["star"])
assert dc["specifics"] >= 4 and dm["specifics"] == 0
assert dc["score"] >= 8 > 3 >= dm["score"], (dc["score"], dm["score"])
assert A.delivery(clean, 50, True, silences=3)["score"] < dc["score"]          # long silences cost
assert A.delivery(clean, 20, True)["pace"] == "too fast"                      # 240 wpm
assert A.delivery(clean, None, False)["seconds"] == round(60 * dc["words"] / 150)  # typed: timed at 150 wpm
gave = A.delivery("Sorry, I'm not sure… I haven't really done that, to be honest.", None, True, wpm=120)
assert gave["gave_up"] and gave["score"] < 4, gave
# the old test still holds: 9 fillers, too fast
d = A.delivery("um so basically I built a dashboard and um it helped the team " * 3, 12, True)
assert d["fillers"] == 9 and d["pace"] == "too fast", d

# --- composure and the weighted total
assert A.composure([], None) == 7.0 and A.composure(["give_up", "stall"], None) == 4.2 and A.composure([], 9) == 9.0
crit = {"content": 8, "fit": 7, "technical": 6, "communication": 7}
parts = A.score_parts(crit, 8.0, [], None)
assert [p["key"] for p in parts] == ["content", "delivery", "composure"] and abs(sum(p["weight"] for p in parts) - 1) < 1e-9
assert parts[0]["score"] == 7.1 and parts[1]["score"] == 7.6 and parts[2]["score"] == 7.0, parts
weak = A.score_parts(crit, 3.0, ["give_up"], None)
assert sum(p["score"] * p["weight"] for p in weak) < sum(p["score"] * p["weight"] for p in parts)  # same words, worse delivery: lower

# --- coaching lines are specific numbers, not generic advice
me = {"signals": A.summary([A.delivery(messy, 20, True)] * 4)}
best = {"signals": A.summary([A.delivery(clean, 50, True)] * 4)}
fb = A.coaching(me, best, "Wei", typed=False)
assert any("a minute" in x and "Wei averaged 0.0" in x for x in fb), fb
assert any("result in 0 of 4" in x for x in fb), fb

# --- draws: realistic spread, persona matters, nobody is perfect
rng = random.Random(7)
q = collections.Counter()
for _ in range(3000):
    for role in A.ROLES:
        p = A.draw(rng, rng.choice(list(A.VIBE)), role, rng.random(), rng.choice(["behavioural", "technical", "situational", "why"]))
        q[p["quality"]] += 1
        q[p["event"]] += 1
        assert p["words"] >= 15 and 0 <= p["nerves"] <= 1 and p["wpm"] > 100
n = 9000
assert 0.03 < (q["give_up"] + q["blank"]) / n < 0.15, q          # roughly one serious stumble an interview
assert 0.15 < q["strong"] / n < 0.4 and q["weak"] / n > 0.15, q
nervous = [A.draw(rng, "Nervous", "rival_peer", 0.5, "behavioural") for _ in range(500)]
calm = [A.draw(rng, "Calm", "rival_peer", 0.5, "behavioural") for _ in range(500)]
assert sum(p["fillers"] / p["words"] for p in nervous) > 2 * sum(p["fillers"] / p["words"] for p in calm)
qs = [{"kind": "technical", "text": "How would you use SQL here?"}] * 4
for _ in range(200):  # the strong rival is never strong in every answer
    plan = A.plan_performance(random.Random(), [{"key": "rival_strong", "skills": ["SQL", "Python"], "persona": {"vibe": "Calm"}}], qs, {"sql"})
    assert sum(r["rival_strong"]["quality"] == "strong" for r in plan) <= 2
assert "about" in A.spec_line(nervous[0]) and len(A.voice_for("Soft and quiet.", nervous[0])) <= 200
assert A.asked({"lead": "Your CV mentions the survey dashboard.", "text": "Tell me about it."}).startswith("Your CV")

# --- the interviewer's mood: poor answers drain patience, good ones restore it; the voice follows the mood
ar = {"interviewer": {"name": "Tan Wei Ming", "voice_style": "Calm and direct."}, "title": "Data Intern", "company": "Acme"}
assert A.set_mood(ar, "ok")["level"] == "calm"
assert A.set_mood(ar, "vague")["level"] == "impatient" and "impatient" in ar["interviewer"]["mood_style"]
assert A.set_mood(ar, "evasive")["level"] == "irritated"
assert A.set_mood(ar, "blank")["level"] == "fed_up" and A.set_mood(ar, "blank")["patience"] == 0  # stays in range
assert A.set_mood(ar, "strong")["patience"] == 12 and len(ar["interviewer"]["mood_style"]) <= 200
# assess falls back to code when the AI is busy; "I don't know" is always a blank, with one pointed follow-up allowed
real = A._ask
A._ask = lambda *x, **k: (_ for _ in ()).throw(A.HTTPException(503, "busy"))
q = {"kind": "behavioural", "text": "Tell me about a project."}
v = A.assess("t", ar, q, "I did it.", True)
assert v["verdict"] == "vague" and v["followup"] == A.PROBES[0]
assert A.assess("t", ar, q, A.SKIP_ANSWER, False) == {"verdict": "blank", "followup": "", "react": ""}
A._ask = real

# --- three seats; skip lines vary and still count as blanks; the interviewer says plainly when moving on
assert len(A.ROLES) == 2
assert all(A.GAVE_UP.search(x) and A.delivery(x, None, False)["gave_up"] for x in A.SKIP_ANSWERS + A.SKIP_REPLIES)
assert all(A.pick(A.SKIP_ANSWERS, t) != A.pick(A.SKIP_ANSWERS, t + 1) for t in range(10))  # never twice in a row
assert all(A.pick(v, t) != A.pick(v, t + 1) for v in A.SKIP_REACT.values() for t in range(6))
h = A.handover("That doesn't answer my question. What did you do?", "evasive", 0, "Tan Wei Ming")
assert h == "Never mind. Let me move on to Tan Wei Ming.", h  # a hanging question is dropped: the student's turn is over
assert A.handover("Okay.", "ok", 1, "Nur Aisyah") == "Okay. Thanks. Nur Aisyah, your turn."
w = A.welcome({"interviewer": {"name": "Tan Wei Ming", "title": "Data Lead"}, "company": "Acme", "title": "Data Intern",
               "questions": [{}] * 4, "candidates": [{"name": "Aina", "you": True}, {"name": "Lim JIA Xin"}, {"name": "Arjun Pillai"}]}, "")
assert "Acme" in w and "4 questions" in w and "all 3 of you" in w and "Aina goes first, then Lim JIA Xin, then Arjun Pillai" in w, w
cv = A.rival_cv({"background": "Interned at a Shah Alam logistics firm", "uni": "UTAR", "months": 6, "skills": ["SQL"]})
assert cv["fictional"] and cv["education"][0]["school"] == "UTAR" and cv["skills"] == ["SQL"]
assert all(not x or x["to"] == "user" for _ in range(50) for x in A.peer_plan(random.Random(), 4))  # rivals never question each other
print("arena delivery checks passed")
