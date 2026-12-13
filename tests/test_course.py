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
                              {"q": "Q4", "options": ["a", "b", "c"], "answer": 2}]},
                    {"title": "Too thin", "slides": [{"kind": "tip", "title": "t", "notes": "n", "quote": "q"}], "quiz": []}]}
mods = clean_course(good, ["sql", "python"])
assert len(mods) == 1, mods                                     # the thin module is dropped
m = mods[0]
assert m["key"] == "sql" and m["skill"] != "ignored"            # code names the skill, not the model
assert [s["kind"] for s in m["slides"]] == ["intro", "code"]    # bad compare (no right items) and unknown kind dropped
assert m["slides"][1]["focus"] == [1]                           # out-of-range and non-int focus lines dropped
assert [q["q"] for q in m["quiz"]] == ["Q1", "Q4"]             # bad key and duplicate options dropped
assert clean_slide({"kind": "flow", "title": "t", "notes": "n", "steps": [{"h": "a"}]}) is None
assert clean_course({"modules": "x"}, ["sql"]) == [] and clean_course(None, ["sql"]) == []
print("test_course: all checks passed")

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
