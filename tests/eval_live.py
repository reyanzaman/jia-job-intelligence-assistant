"""End-to-end evaluation on real listings with three FICTIONAL students (no real personal data).

Runs the real mission (Gemini + stored JSearch listings) and checks each output independently of the code that made it.
Run:  .venv\\Scripts\\python -m tests.eval_live        (costs about 3-5 US cents)
Writes EVAL.md with the results table.
"""
import re
import time
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()
from unlockd import agent, llm  # noqa: E402
from unlockd.cv import read_text, xray  # noqa: E402
from unlockd.skills import scan  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PERSONAS = [
    {"name": "Aina (PDF CV, two-column)", "cv": ROOT / "demo/aina_demo_cv_two_column.pdf", "role": "Data analyst"},
    {"name": "Aina (phone photo of CV)", "cv": ROOT / "demo/aina_demo_cv_photo.png", "role": "Software / Backend"},
    {"name": "Mei (no CV, typed skills)", "cv": None, "role": "Marketing",
     "skills": "social media, content writing, photoshop, excel", "projects": ["Ran the Instagram page for a campus club, grew it to 1,200 followers"]},
]
LEARN = agent.LEARNING  # same definition as the guard; the check itself re-scans the final letters independently


def run(p: dict) -> dict:
    S = agent.new_session()
    t0 = time.time()
    gate = agent.t_find_internships(S).get("blocked") is True  # must be locked before the brief is complete
    S["profile"].update(target_role=p["role"], location="XMUM, Sepang", radius_km=40, remote_ok=True,
                        start_date="March 2027, 6 months", work_status="Malaysian citizen/PR")
    if p["cv"]:
        agent.add_cv(S, p["cv"])
    agent.t_update_profile(S, skills=[{"skill": s.strip(), "evidence": "typed"} for s in p.get("skills", "").split(",") if s.strip()],
                           projects=p.get("projects", []))
    if not p["cv"]:  # same as the brief form's "I don't have a CV" fields
        agent.manual_cv(S, "Mei Tan (fictional)", "mei.demo@example.com", "+60 12-000 0001", "BA Communication, XMUM, 2024-2028")
    gate &= agent.t_find_internships(S).get("blocked") is True  # still locked: complete but not confirmed by the student
    S["profile"]["confirmed"], S["auto_prepare"] = True, 3
    res = agent.run_mission(S)
    secs = time.time() - t0

    have = set(S["profile"]["skills"])
    packs = [c for c in res["cards"] if c["type"] == "pack"]
    unl = next((c for c in res["cards"] if c["type"] == "unlock"), {})
    invented, ats, letter_claims = 0, [], 0
    for c in packs:
        pdf = agent.OUT / S["id"] / c["files"]["pdf"]
        invented += len(scan(read_text(pdf)[0]) - have)                 # skills on the CV with no evidence
        ats.append(xray(pdf)["ats_score"])
        for sent in re.split(r"(?<=[.!?])\s+", c["cover_letter"]):      # letter claims a missing skill without "learning"
            if (scan(sent) - have) and not LEARN.search(sent):
                letter_claims += 1
    best = (unl.get("projects") or [{}])[0].get("unlocks")
    facts = {str(n) for c in res["cards"] for n in (c.get("total"), c.get("qualified"), c.get("qualified_now")) if n is not None}
    if best is not None:
        facts |= {str(best), str(unl["qualified_now"] + best)}
    facts |= {str(len(packs))}
    nums = set(re.findall(r"\b\d+\b", res["reply"]))
    return {"persona": p["name"], "role": p["role"], "skills": len(have), "gate_held": gate,
            "steps_ok": all(s["state"] == "done" for s in res["trace"]) and len(res["trace"]) == 3,
            "nearby": next((c["total"] for c in res["cards"] if c["type"] == "jobs"), 0),
            "qualified": f"{unl.get('qualified_now', '-')} → {unl.get('qualified_after', '-')}",
            "packs": len(packs), "guard_removed": sum(c.get("removed", 0) for c in packs), "invented_on_cv": invented,
            "letter_claims": letter_claims, "ats_min": min(ats) if ats else None,
            "summary_numbers_real": nums <= facts, "cost_usd": round(llm.spent(S["id"]), 4), "secs": round(secs, 1),
            "summary": res["reply"]}


if __name__ == "__main__":
    rows = []
    for i, p in enumerate(PERSONAS):
        if i:
            time.sleep(60)  # stay under the free-tier 15 requests/minute
        rows.append(run(p))
        print(p["name"], "done")
    cols = ["persona", "role", "skills", "gate_held", "steps_ok", "nearby", "qualified", "packs", "guard_removed",
            "invented_on_cv", "letter_claims", "ats_min", "summary_numbers_real", "cost_usd", "secs"]
    table = ["| " + " | ".join(cols) + " |", "|" + "---|" * len(cols)]
    table += ["| " + " | ".join(str(r[c]) for c in cols) + " |" for r in rows]
    out = ["# Unlockd evaluation", "", f"Run on {time.strftime('%Y-%m-%d %H:%M')} with model `{llm.MODEL}` against the stored "
           "JSearch snapshot. All three students are fictional.", "", *table, "",
           "**What each column checks**", "",
           "- `gate_held`: market tools refused to run before the brief was complete and confirmed by the student.",
           "- `steps_ok`: search, Unlock and application steps all ran and finished.",
           "- `guard_removed`: CV lines the no-invention guard removed because they claimed unproven skills.",
           "- `invented_on_cv`: skills found on the final CV PDFs that the student has no evidence for (target 0).",
           "- `letter_claims`: cover-letter sentences that claim a missing skill without saying the student is learning it (target 0).",
           "- `ats_min`: lowest ATS-readability score among the generated CVs (out of 100).",
           "- `summary_numbers_real`: every number Jia said aloud appears in the real results.",
           "", "**Summaries Jia spoke**", ""] + [f"- {r['persona']}: {r['summary']}" for r in rows]
    (ROOT / "EVAL.md").write_text("\n".join(out), encoding="utf-8")
    print("\n".join(table))
