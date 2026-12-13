"""Run: .venv\\Scripts\\python -m tests.test_course   (plain asserts, offline: no network, no AI calls)"""
from unlockd.classroom import clean_course, clean_slide

good = {"modules": [{"skill": "ignored", "title": "SQL basics", "goal": "Query data", "icon": "data",
                     "slides": [{"kind": "intro", "title": "Why SQL", "notes": "n", "lead": "Data lives in tables", "points": ["a", "b"]},
                                {"kind": "code", "title": "SELECT", "notes": "n", "lang": "sql", "code": "SELECT *\nFROM t;", "focus": [1, 9, "x"]},
                                {"kind": "compare", "title": "Joins", "notes": "n", "left": {"label": "Inner", "items": ["x"]}, "right": {"label": "Left"}},
                                {"kind": "video", "title": "x", "notes": "n"}],
                     "quiz": [{"q": "Q1", "options": ["a", "b", "c", "d"], "answer": 1, "why": "w"},
                              {"q": "Q2", "options": ["a", "b", "c", "d"], "answer": 7},
                              {"q": "Q3", "options": ["a", "a", "c", "d"], "answer": 0},
                              {"q": "Q4", "options": ["a", "b", "c"], "answer": 2}],
                     "takeaways": ["Write a SELECT", 7, ""], "use_it": "  Daily   reports ", "asks": "not a list"},
                    {"title": "Too thin", "slides": [{"kind": "tip", "title": "t", "notes": "n", "quote": "q"}], "quiz": []}]}
mods = clean_course(good, ["sql", "python"])
assert len(mods) == 1, mods                                     # the thin module is dropped
m = mods[0]
assert m["key"] == "sql" and m["skill"] != "ignored"            # code names the skill, not the model
assert [s["kind"] for s in m["slides"]] == ["intro", "code"]    # bad compare (no right items) and unknown kind dropped
assert m["slides"][1]["focus"] == [1]                           # out-of-range and non-int focus lines dropped
assert [q["q"] for q in m["quiz"]] == ["Q1", "Q4"]             # bad key and duplicate options dropped
assert m["takeaways"] == ["Write a SELECT", "7"] and m["use_it"] == "Daily reports" and m["asks"] == []  # summary fields cleaned
seven = [{"kind": "tip", "title": f"t{i}", "notes": "n", "quote": "q"} for i in range(9)]
assert len(clean_course({"modules": [{"slides": seven, "quiz": good["modules"][0]["quiz"]}]}, ["sql"])[0]["slides"]) == 7
assert clean_slide({"kind": "flow", "title": "t", "notes": "n", "steps": [{"h": "a"}]}) is None
assert clean_course({"modules": "x"}, ["sql"]) == [] and clean_course(None, ["sql"]) == []
print("test_course: all checks passed")

# --- topics: a student with no gaps still gets a course; levels come from code, a skill check outranks the CV
from unlockd import classroom as C

C.jobsdb.get = lambda jid: {"description": "Must have Python. Strong SQL required. Docker is a plus. English.", "skills": set()}
dec = lambda gaps, now: {"j": {"gaps": [{"skill": g, "importance": "high"} for g in gaps], "now": {"chance": now}}}  # noqa: E731
S0 = {"profile": {"skills": {"python": "Project: built a scraper", "sql": "Project: reports", "docker": "Project: deploy"}},
      "v2": {"analysis": {"decisions": dec([], 55)}}}
sk, are_gaps = C.topics(S0, "j")
assert not are_gaps and sorted(sk) == ["docker", "python", "sql"], sk
assert C.levels(S0, "j", sk)[0] == "advanced"
S1 = {"profile": {"skills": {"excel": "listed in skills"}}, "v2": {"analysis": {"decisions": dec(["python", "sql", "docker", "english"], 5)}}}
sk, are_gaps = C.topics(S1, "j")
assert are_gaps and sk[:3] == ["python", "sql", "docker"] and "english" not in sk, sk
assert C.levels(S1, "j", sk) == ("beginner", {k: "beginner" for k in sk})
S1["v2"]["verified"] = {"python": {"level": "advanced", "score": 90}, "sql": {"level": "intermediate", "score": 60}, "x": "junk"}
lvl, per = C.levels(S1, "j", sk)
assert per["python"] == "advanced" and per["sql"] == "intermediate" and per["docker"] == "beginner" and lvl == "advanced", (lvl, per)
assert C._cache_path("j", sk, per) != C._cache_path("j", sk, {k: "beginner" for k in sk})  # the level is in the cache key
print("test_course: topic and level checks passed")

# --- a module checkpoint is graded by the checkpoint route itself, and a quiz the user opened on its own is kept
from unlockd import classroom, prep

keys = [[{"q": "Q1", "kind": "mcq", "options": ["a", "b", "c"], "answer": 1, "why": "because"},
         {"q": "Q2", "kind": "mcq", "options": ["a", "b", "c"], "answer": 0, "why": ""}]]
own = [{"q": "Other", "kind": "short", "answer": "x"}]
S = {"id": "t", "profile": {"skills": {}}, "v2": {"course": {"modules": [{"skill": "SQL", "quiz": []}]}, "course_keys": keys,
                                                 "quiz": {"sql": own}}}
classroom.session = prep.session = lambda *_: S
prep.state, prep.rescore = (lambda S: {}), (lambda S: None)
out = classroom.module_checkpoint(classroom.ModuleAnswers(id="t", module=0, answers=[{"q": "Q1", "a": 1}, {"q": "Q2", "a": 2}]))
assert out["result"]["score"] == 50 and out["result"]["feedback"][0]["why"] == "because", out
assert S["v2"]["course"]["checkpoints"]["SQL"] == 50 and "sql" not in S["profile"]["skills"]
assert S["v2"]["quiz"]["sql"] is own                                   # the user's own quiz is put back
out = classroom.module_checkpoint(classroom.ModuleAnswers(id="t", module=0, answers=[{"q": "Q1", "a": 1}, {"q": "Q2", "a": 0}]))
assert out["result"]["score"] == 100 and "checkpoint" in S["profile"]["skills"]["sql"].lower()
try:
    classroom.module_checkpoint(classroom.ModuleAnswers(id="t", module=3, answers=[]))
    raise AssertionError("accepted a missing module")
except classroom.HTTPException as e:
    assert e.status_code == 400
print("test_course: checkpoint route checks passed")

# --- one call per module, in parallel: a failed module is left out and a partial course is not cached
import tempfile
from pathlib import Path

C.CACHE = Path(tempfile.mkdtemp())
mod = good["modules"][0]
C.llm.chat = lambda msgs, *a, **k: (_ for _ in ()).throw(TimeoutError()) if "docker" in msgs[1]["content"].split("module on:")[1].lower() else {"modules": [mod]}
out = C.build_modules({"id": "t"}, "j", ["python", "sql", "docker"], {"python": "advanced", "sql": "beginner", "docker": "beginner"})
assert [m["key"] for m in out] == ["python", "sql"] and out[0]["level"] == "advanced" and not list(C.CACHE.iterdir()), out
assert "ADVANCED" not in str(C.PITCH["beginner"])
C.OM, C.OM_PUBLIC = "http://127.0.0.1:9", "http://om.test"  # nothing listens: the demo falls back to the known stage
import os
os.environ.pop("OPENMAIC_DEMO_STAGE", None)
assert C.demo_stage() == C.DEMO_STAGE
print("test_course: parallel build and demo class checks passed")
