"""One-off: generate Jia's fictional illustrated avatars with OpenAI's image model and write web/public/faces/manifest.json.

    .venv\\Scripts\\python scripts\\make_faces.py --one     # one test image; prints its token usage and estimated cost
    .venv\\Scripts\\python scripts\\make_faces.py           # the whole set (skips files that already exist)

Every face is of a fictional person. Each one is logged to the app's spend total ("track1-images").
The manifest maps group -> gender -> age band -> files; unlockd/arena.py reads it to give each invented person a face
that matches their name's community, gender and age."""
import base64
import io
import json
import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from openai import OpenAI
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "faces"
load_dotenv(ROOT / ".env")
sys.path.insert(0, str(ROOT))
from unlockd import llm  # noqa: E402  (after load_dotenv, so the spend log uses the same settings)

MODEL = os.getenv("IMAGE_MODEL") or "gpt-image-2"
QUALITY = os.getenv("IMAGE_QUALITY") or "low"
PRICE_IN, PRICE_OUT = float(os.getenv("IMAGE_PRICE_IN_PER_M", "10")), float(os.getenv("IMAGE_PRICE_OUT_PER_M", "40"))  # conservative
CAP_USD = 1.20

GROUPS = {  # who the pools' names belong to
    "malay": "Malaysian Malay", "chinese": "Malaysian Chinese", "indian": "Malaysian Indian (Tamil)",
    "sea": "Southeast Asian (Filipino or Thai)", "white": "white European", "black": "Black African",
    "hispanic": "Latino", "mideast": "Arab Middle Eastern"}
LOCAL = ("malay", "chinese", "indian")  # Malaysia is the demo country: two of every face
YOUNG_SET = ["at home, a plain bedroom wall and a bookshelf behind, lit by a desk lamp", "in a quiet university library",
             "on a university campus, blurred trees and buildings behind", "in a small study room with a whiteboard"]
SENIOR_SET = ["in a modern office meeting room, glass wall behind", "in a home office with a plant and shelves behind",
              "at an office desk, open-plan office softly blurred behind", "in a bright corporate office corridor"]


def plan() -> list[tuple[str, str, str, int, str]]:
    """(group, gender, band, n, setting) for every face."""
    out = []
    for g in GROUPS:
        for sex in "fm":
            for band, sets in (("young", YOUNG_SET), ("senior", SENIOR_SET)):
                for n in range(1, (2 if g in LOCAL or band == "young" else 1) + 1):  # a panel seats three young rivals
                    out.append((g, sex, band, n, sets[(len(out) + n) % len(sets)]))
    return out


def prompt(g: str, sex: str, band: str, setting: str, n: int) -> str:
    who = "man" if sex == "m" else "woman"
    age = "21-year-old university student" if band == "young" else ("42-year-old" if n % 2 else "36-year-old") + " hiring manager"
    dress = ("casual smart clothes" if band == "young" else "business casual clothes")
    if g == "malay" and sex == "f":
        dress += ", wearing a neat tudung (hijab)" if n == 1 or band == "senior" else ""
    bg = ["soft lavender", "pale mint", "warm peach", "light sky blue", "soft sand", "pale rose"][(hash(g) + n + len(sex)) % 6]
    return (f"Modern illustrated avatar for an app, head and shoulders of a fictional {age} {GROUPS[g]} {who} in {dress}. "
            f"Clean flat vector illustration with soft shading, friendly natural expression, facing the viewer, centred so it "
            f"crops well to a circle, plain {bg} background. Stylised, clearly a drawing, not a photo. "
            f"No text, no logos, no watermark, no border.")


def main() -> None:
    one = "--one" in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    key = os.getenv("OPENAI_API_KEY") or os.getenv("LLM_API_KEY")
    if not key:
        sys.exit("No OpenAI key in the environment (.env)")
    cli = OpenAI(api_key=key, timeout=120)
    spent, manifest = 0.0, {}
    for g, sex, band, n, setting in plan():
        name = f"{g}-{sex}-{band}-{n}.webp"
        manifest.setdefault(g, {}).setdefault(sex, {}).setdefault(band, []).append(name)
        if (OUT / name).exists():
            continue
        if spent >= CAP_USD - 0.05:
            print("stopping: image budget reached"); break
        r = cli.images.generate(model=MODEL, prompt=prompt(g, sex, band, setting, n), size="1024x1024", quality=QUALITY, n=1)
        u = getattr(r, "usage", None)
        cost = (u.input_tokens * PRICE_IN + u.output_tokens * PRICE_OUT) / 1e6 if u else 0.02
        spent += cost
        llm._log("track1-images", cost)
        img = Image.open(io.BytesIO(base64.b64decode(r.data[0].b64_json))).convert("RGB").resize((256, 256), Image.LANCZOS)
        img.save(OUT / name, "WEBP", quality=82, method=6)
        print(f"{name}: {(OUT / name).stat().st_size // 1024} KB, usage {u and u.model_dump()}, ~${cost:.4f} (total ${spent:.3f})", flush=True)
        if one:
            break
    # only list files that exist, so the app never points at a missing face
    manifest = {g: {s: {b: [f for f in fs if (OUT / f).exists()] for b, fs in bands.items()} for s, bands in sx.items()}
                for g, sx in manifest.items()}
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=1))
    print(f"done: ${spent:.3f} spent this run")


if __name__ == "__main__":
    main()
