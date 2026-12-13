"""Run: .venv\\Scripts\\python -m tests.test_verify   (plain asserts, offline: no network, no AI calls)"""
from unlockd.verify import clean, credit, grade, level, verdict

MCQ = lambda d, ans=1: {"q": f"{d} q", "kind": "mcq", "difficulty": d, "options": ["a", "b", "c", "d"], "answer": ans}  # noqa: E731
raw = {"skills": [
    {"skill": "sql", "questions": [MCQ("easy"), MCQ("medium"), MCQ("hard", 2),
                                   {"q": "Slow query?", "kind": "short", "difficulty": "medium", "keywords": ["index|indexes", "explain", "join", "where"]}]},
    {"skill": "Python", "questions": [MCQ("easy"), MCQ("medium", 9), {"q": "x", "kind": "short", "keywords": ["only"]}]},  # too few valid
]}
qs = clean(raw, ["sql", "python"])
assert [q["skill"] for q in qs] == ["sql"] * 4, "a skill with under 3 usable questions is dropped"
assert qs[3]["keywords"][0] == "index|indexes" and qs[2]["answer"] == 2
try:
    clean({"skills": []}, ["sql"])
    raise AssertionError("empty quiz must fail")
except ValueError:
    pass

# credit: MCQ by index, short by keyword share (half the keywords = full marks), short answers earn nothing
assert credit(qs[0], 1) == 1 and credit(qs[0], "1") == 1 and credit(qs[0], 0) == 0 and credit(qs[0], "") == 0
assert credit(qs[3], "I would run EXPLAIN and add indexes on the join column") == 1.0
assert credit(qs[3], "I would run explain on it and see") == 0.5
assert credit(qs[3], "index join") == 0.0

# weighted score: easy 1, medium 2, hard 3 (total 8 here)
all_right = grade(qs, [1, 1, 2, "add an index then check explain output carefully"], {"sql": "CV: SQL, Python"})
assert all_right["sql"] == {"level": "advanced", "score": 100, "claimed": "CV: SQL, Python", "verdict": "verified"}
no_hard = grade(qs, [1, 1, 0, "add an index then check explain output carefully"], {})["sql"]
assert no_hard["score"] == 62 and no_hard["level"] == "intermediate" and no_hard["verdict"] == "partly verified"
only_easy = grade(qs, [1], {})["sql"]  # missing answers count as wrong
assert only_easy["score"] == 12 and only_easy["level"] == "beginner" and only_easy["verdict"] == "not verified"

assert level(90, 0) == "intermediate", "advanced needs the hard question"
assert level(75, 1) == "advanced" and level(44, 1) == "beginner"
assert verdict(70) == "verified" and verdict(40) == "partly verified" and verdict(39) == "not verified"
print("test_verify: all checks passed")
