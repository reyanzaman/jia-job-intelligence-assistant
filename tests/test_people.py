"""Run: .venv\\Scripts\\python -m tests.test_people   (plain asserts, offline: no network, no AI calls)
Everyone JIA invents (interviewer, rivals, counsellor, classmates, reviewer) is drawn fresh from the user's country, with a
gender that matches their voice and portrait, and no two people in one cast share a name, voice or face."""
import random
from pathlib import Path

from unlockd import arena, classroom, llm

FACES = Path(__file__).resolve().parent.parent / "web" / "public" / "faces"


def check(ppl: list[dict], country: str) -> None:
    pool = {n.strip(): (g, sex) for g, (m, f) in arena.NAMES[country].items() for sex, side in (("m", m), ("f", f))
            for n in side.split(",")}
    assert len({p["name"] for p in ppl}) == len(ppl) and len({p["voice"] for p in ppl}) == len(ppl), ppl
    for p in ppl:
        assert pool[p["name"]] == (p["origin"], p["gender"]), p                    # name from this country, right gender
        assert p["voice"] in arena.VOICES[p["gender"]] and p["voice"] in llm.VOICES, p  # voice matches the gender
        if arena.FACES and p["face"]:  # about half the people have an avatar; the rest show their initial
            g = arena.FACE_GROUP.get(p["origin"], "white")
            assert p["face"].removeprefix("/faces/") in arena.FACES[g][p["gender"]][p["band"]], p  # matching portrait
            assert (FACES / p["face"].removeprefix("/faces/")).exists(), p
    faces = [p["face"] for p in ppl if p["face"]]
    assert len(faces) == len(set(faces)), ppl


# every pool: both genders in each community, and every community has a portrait set for both genders and ages
for country, groups in arena.NAMES.items():
    for g, (m, f) in groups.items():
        assert m.strip() and f.strip(), (country, g)
        if arena.FACES:
            fg = arena.FACE_GROUP.get(g, "white")
            assert all(arena.FACES[fg][s][b] for s in "mf" for b in ("young", "senior")), (country, g, fg)

seen = set()
for country in arena.NAMES:
    for _ in range(25):
        ppl = arena.cast(country, avoid="Aina", rng=random.Random())
        check(ppl, country)
        assert ppl[0]["band"] == "senior" and all(p["band"] == "young" for p in ppl[1:])
        seen.add(tuple(p["name"] for p in ppl))
assert len(seen) > 20 * len(arena.NAMES), "casts should be fresh every time, not a fixed set"

# the classroom draws from the same pool: four fresh local people every new course
S = {"v2": {"prefs": {"location": {"label": "Sepang, Selangor, Malaysia", "country": "Malaysia"}}}, "profile": {"cv": {"name": "Aina Rahman"}}}
casts = set()
for _ in range(20):
    names, ppl = classroom.pick_cast(S)
    check(list(ppl.values()), "malaysia")
    assert [ppl[k]["band"] for k in ("maya", "arif", "lin", "sam")] == ["senior", "young", "young", "senior"]
    assert all(len(p["voice_style"]) <= 200 for p in ppl.values()) and "Aina" not in names.values()
    casts.add(tuple(names.values()))
assert len(casts) > 15

# where the user is: ISO codes, names, a "City, Country" label, then the job's country
c = lambda prefs, job=None: arena._country({"v2": {"prefs": prefs}, "profile": {}}, job)  # noqa: E731
assert c({"location": {"country": "MY"}}) == c({"countries": ["Malaysia"]}) == "malaysia"
assert c({"location": {"label": "Leeds, United Kingdom"}}) == "united kingdom"
assert c({"location": {"country": "jp"}}) == "japan" and c({}, {"country": "UAE"}) == "united arab emirates"
assert c({}) == ""  # unknown: the international mix (the classroom falls back to Malaysia, the campus)

# voices differ within a panel and each rival's speaking style follows their persona
rng = random.Random(4)
confs = rng.sample(arena.CONFIDENCE, 3)
styles = {arena.voice_style(x[2], "malaysia") for x in confs}
assert len(styles) == 3 and all(s and "accent" not in s and len(s) <= 200 for s in styles)  # in-character delivery, no put-on accent
print("test_people: all checks passed")
