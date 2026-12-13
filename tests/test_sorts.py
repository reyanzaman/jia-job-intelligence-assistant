"""'Best skill fit' and 'Best chance' rank differently: fit reads only the student vs the requirements, chance adds what
the listing says about competition. Offline, no API. Run: python -m tests.test_sorts"""
import time

from unlockd.chance import chance

day = lambda n: time.strftime("%Y-%m-%d", time.gmtime(time.time() - n * 86400))
user = {"skills": {"python": "Project: tracker", "sql": "Project: db", "excel": "CV: listed in skills"}, "ats": 70, "months_experience": 3}
jobs = {
    # every skill matches, but remote, 40 days old, not an intern title, on a one-click board
    "crowded": {"title": "Data Analyst", "skills": {"python", "sql", "excel"}, "posted": day(40), "remote": True,
                "source": "Google Jobs via JSearch (LinkedIn)", "description": "Must know Python, SQL and Excel."},
    # half the skills, but a fresh intern listing with 3 openings, applied to by email
    "open": {"title": "Data Intern", "skills": {"python", "sql", "tableau", "r"}, "posted": day(2), "apply_email": "hr@example.com",
             "source": "Hiredly", "description": "We are hiring 3 interns. Must know Python and SQL. Tableau and R are a plus."},
    # little match, middling listing
    "far": {"title": "Software Engineer Intern", "skills": {"java", "spring", "sql"}, "posted": day(10), "source": "Indeed",
            "description": "Must know Java and Spring. SQL preferred."},
}
r = {k: chance(user, j) for k, j in jobs.items()}
by_fit = sorted(r, key=lambda k: -r[k]["skill_fit"])
by_chance = sorted(r, key=lambda k: -r[k]["chance"])
assert by_fit[0] == "crowded" and by_chance[0] == "open", (by_fit, by_chance, {k: (v["skill_fit"], v["chance"]) for k, v in r.items()})
assert by_fit != by_chance
# each score explains itself, and the chance reasons cite only listing facts that exist
assert any("3 interns" in w["text"] for w in r["open"]["why"]) and any("email" in w["text"] for w in r["open"]["why"])
assert any("Remote" in w["text"] for w in r["crowded"]["why"]) and any("LinkedIn" in w["text"] for w in r["crowded"]["why"])
assert r["crowded"]["fit_why"][0]["text"].startswith("3 of 3") and r["far"]["why"][0]["text"].startswith("Skill fit")
# missing data is left out, not guessed: no date, source or openings here, so only the title counts
bare = chance(user, {"title": "Analyst", "skills": {"python"}, "description": ""})
assert {f["key"]: f["score"] for f in bare["factors"]}["competition"] == 0.45  # only the "not an intern title" signal
print("sort checks passed:", by_fit, "vs", by_chance)
