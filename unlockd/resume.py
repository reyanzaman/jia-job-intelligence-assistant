"""The v2 resume: JSON Resume (jsonresume.org) plus a design block (`meta`), one HTML template per design that feeds
both the live preview and the PDF (PyMuPDF Story), and a DOCX twin. Four designs are ATS-safe (one column, standard
headings, real text, no layout tables or images); three are "designed" (a sidebar, a dark band, skill tags) and read
less reliably in portals, so the picker says so."""
import base64
import copy
import hashlib
import html
import io
import json
import re
from pathlib import Path
from string import Template

import docx
import pymupdf
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor
from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel

from . import agent
from . import cv as cvmod
from . import jobs as jobsdb
from .skills import canon, nice, scan
from .v2 import background, rescore, _lock, session, state, step

router = APIRouter()
TEMPLATES_DIR = Path(__file__).parent / "templates"
TEMPLATES = ("classic", "modern", "compact", "elegant", "studio", "bold", "editorial")
DESIGNED = {"studio", "bold", "editorial"}  # look-first designs: best for emailing or printing, not for ATS portals
# name: (browser stack, PyMuPDF built-in fallback, [(regular, bold, italic, bold italic) font files: Windows, then Linux twins])
FONTS = {
    "Arial": ("Arial, 'Liberation Sans', Helvetica, sans-serif", "sans-serif",
              [("arial.ttf", "arialbd.ttf", "ariali.ttf", "arialbi.ttf"),
               ("LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf", "LiberationSans-Italic.ttf", "LiberationSans-BoldItalic.ttf")]),
    "Segoe UI": ("'Segoe UI', -apple-system, system-ui, 'Helvetica Neue', Arial, sans-serif", "sans-serif",
                 [("segoeui.ttf", "segoeuib.ttf", "segoeuii.ttf", "segoeuiz.ttf")]),
    "Trebuchet MS": ("'Trebuchet MS', 'Lucida Grande', 'Segoe UI', sans-serif", "sans-serif",
                     [("trebuc.ttf", "trebucbd.ttf", "trebucit.ttf", "trebucbi.ttf")]),
    "Georgia": ("Georgia, 'Times New Roman', serif", "serif", [("georgia.ttf", "georgiab.ttf", "georgiai.ttf", "georgiaz.ttf")]),
    "Garamond": ("Garamond, 'EB Garamond', 'Times New Roman', serif", "serif", [("GARA.TTF", "GARABD.TTF", "GARAIT.TTF", "")]),
    "Times New Roman": ("'Times New Roman', 'Liberation Serif', Times, serif", "serif",
                        [("times.ttf", "timesbd.ttf", "timesi.ttf", "timesbi.ttf"),
                         ("LiberationSerif-Regular.ttf", "LiberationSerif-Bold.ttf", "LiberationSerif-Italic.ttf", "LiberationSerif-BoldItalic.ttf")]),
}  # Calibri, Cambria and Palatino are left out: their ligatures come out of the PDF as junk characters an ATS can't read
OLD_FONTS = {"Inter": "Segoe UI", "Roboto": "Arial", "Source Serif": "Georgia"}  # names saved by earlier versions
FONT_DIRS = [Path("C:/Windows/Fonts"), Path("/usr/share/fonts"), Path("/usr/local/share/fonts")]
PRESETS = {"classic": ("Georgia", "#1f3a5f"), "modern": ("Segoe UI", "#1d4ed8"),  # each design's own font + accent
           "compact": ("Arial", "#0f766e"), "elegant": ("Garamond", "#7a2e3a"),
           "studio": ("Trebuchet MS", "#0f766e"), "bold": ("Segoe UI", "#b45309"), "editorial": ("Georgia", "#7a2e3a")}
UPPER = {"modern": ("h2",), "compact": ("h2",), "elegant": ("h2",), "studio": ("h2",), "bold": ("h2",), "editorial": ("h2",)}  # MuPDF ignores text-transform, so the PDF gets real capitals
SEPARATORS = {"classic": " | ", "modern": "  ·  ", "compact": "  |  ", "elegant": "  ·  ", "studio": " | ", "bold": "   /   ", "editorial": "  ·  "}  # contact line
SECTIONS = ("summary", "work", "projects", "education", "skills", "certificates", "languages")
HEADINGS = {"summary": "Summary", "work": "Experience", "projects": "Projects", "education": "Education",
            "skills": "Skills", "certificates": "Certifications", "languages": "Languages"}
MARGINS = {"classic": (54, 46), "modern": (46, 38), "compact": (36, 30), "elegant": (60, 50),
           "studio": (30, 44), "bold": (46, 40), "editorial": (62, 54)}  # PDF points (x, y); studio's x is the main column's
BLEED = {"modern", "bold"}  # header band runs to the page edges; content is padded instead of the page
SPLIT = {"studio"}  # two flows: a tinted sidebar (contact + SIDE sections) and the main column
SIDE, SIDE_W, SIDE_PAD = ("education", "skills", "certificates", "languages"), 0.33, 22
CHIPS = {"studio", "bold"}  # skills as tinted tags
DOCX_AS = {"studio": "compact", "bold": "modern", "editorial": "classic"}  # ponytail: Word twins reuse the nearest one-column look
CENTRED = {"classic", "elegant"}  # photo sits centred above the name; other one-column designs put it right of the header
PHOTO_PT = {"compact": 52, "studio": 96}  # photo width in points (height is 5:4 of it); 64 for the rest
PHOTO_MAX, PHOTO_W = 3_000_000, 360  # upload limit (bytes); stored width in pixels (4:5 portrait, re-encoded JPEG)
DEFAULT_META = {"template": "classic", "accent": PRESETS["classic"][1], "font": PRESETS["classic"][0], "size": 10.5, "spacing": 1.0,
                "sections": list(SECTIONS), "job_id": ""}

# ---------------------------------------------------------------- schema + validation
S_, L_ = ("str", 300), ("str", 2000)
SHAPE = {
    "basics": {"name": S_, "label": S_, "email": S_, "phone": S_, "url": S_, "summary": L_,
               "location": {"city": S_, "region": S_, "countryCode": S_}, "profiles": [{"network": S_, "username": S_, "url": S_}]},
    "work": [{"name": S_, "position": S_, "url": S_, "location": S_, "startDate": S_, "endDate": S_, "summary": L_, "highlights": [S_]}],
    "education": [{"institution": S_, "studyType": S_, "area": S_, "startDate": S_, "endDate": S_, "score": S_, "courses": [S_]}],
    "projects": [{"name": S_, "description": L_, "url": S_, "startDate": S_, "endDate": S_, "highlights": [S_], "keywords": [S_]}],
    "skills": [{"name": S_, "level": S_, "keywords": [S_]}],
    "certificates": [{"name": S_, "issuer": S_, "date": S_, "url": S_}],
    "languages": [{"language": S_, "fluency": S_}],
}
MAX_ITEMS = 40


def _clean(v, shape, path: str):
    if isinstance(shape, tuple):
        if v is None:
            return ""
        if isinstance(v, bool) or not isinstance(v, (str, int, float)):
            raise ValueError(f"{path} must be text")
        v = str(v).strip()
        if len(v) > shape[1]:
            raise ValueError(f"{path} is too long (max {shape[1]} characters)")
        return v
    if isinstance(shape, list):
        if v is None:
            return []
        if not isinstance(v, list):
            raise ValueError(f"{path} must be a list")
        if len(v) > MAX_ITEMS:
            raise ValueError(f"{path} has too many entries (max {MAX_ITEMS})")
        return [_clean(x, shape[0], f"{path}[{i}]") for i, x in enumerate(v)]
    if v is None:
        v = {}
    if not isinstance(v, dict):
        raise ValueError(f"{path} must be an object")
    return {k: _clean(v.get(k), s, f"{path}.{k}") for k, s in shape.items()}  # unknown keys are dropped


def clean_meta(new: dict | None, old: dict | None) -> dict:
    m = {**DEFAULT_META, **(old or {})}
    new = new or {}
    if not isinstance(new, dict):
        raise ValueError("meta must be an object")
    if "template" in new:
        if new["template"] not in TEMPLATES:
            raise ValueError(f"meta.template must be one of {', '.join(TEMPLATES)}")
        m["template"] = new["template"]
    if "accent" in new:
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(new["accent"])):
            raise ValueError("meta.accent must be a colour like #1d4ed8")
        m["accent"] = new["accent"]
    m["font"] = OLD_FONTS.get(m["font"], m["font"])
    if "font" in new:
        new = {**new, "font": OLD_FONTS.get(new["font"], new["font"])}
        if new["font"] not in FONTS:
            raise ValueError(f"meta.font must be one of {', '.join(FONTS)}")
        m["font"] = new["font"]
    for k, lo, hi in (("size", 8, 14), ("spacing", 0.8, 1.6)):
        if k in new:
            try:
                x = float(new[k])
            except (TypeError, ValueError):
                raise ValueError(f"meta.{k} must be a number")
            if not lo <= x <= hi:
                raise ValueError(f"meta.{k} must be between {lo} and {hi}")
            m[k] = x
    if "sections" in new:
        secs = new["sections"]
        if not isinstance(secs, list) or any(s not in SECTIONS for s in secs):
            raise ValueError(f"meta.sections may only contain {', '.join(SECTIONS)}")
        m["sections"] = list(dict.fromkeys(secs))
    if "job_id" in new:
        m["job_id"] = str(new["job_id"] or "")[:120]
    return m  # ats, ats_issues, removed: set by the server only, kept from `old`


def validate(resume: dict, old_meta: dict | None = None) -> dict:
    """User edits -> a clean JSON Resume with meta. Raises ValueError with the field that is wrong."""
    if not isinstance(resume, dict):
        raise ValueError("resume must be an object")
    out = _clean(resume, SHAPE, "resume")
    out["meta"] = clean_meta(resume.get("meta"), old_meta)
    return out


# ---------------------------------------------------------------- build from the CV (facts only)
def _dates(s: str) -> tuple[str, str]:
    """'Jun - Dec 2025' -> ('Jun 2025', 'Dec 2025'); '2027 (expected)' -> 'Expected 2027', so the CV check accepts them."""
    fix = lambda d: re.sub(r"^((?:19|20)\d{2})\s*\(?(expected|exp\.?)\)?$", r"Expected \1", d.strip(), flags=re.I)  # noqa: E731
    parts = re.split(r"\s+(?:-|–|—|to)\s+|\s*[–—]\s*", (s or "").strip(), maxsplit=1)
    a, b = (fix(parts[0]), fix(parts[1])) if len(parts) == 2 else (fix(s or ""), "")
    y = re.search(r"\b(?:19|20)\d{2}\b", b)
    if y and re.fullmatch(r"[a-z]{3,9}\.?", a, re.I) and a[:3].lower() in MONTHS:  # the year written once, after the end month
        a = f"{a} {y.group(0)}"
    return a, b


def _network(url: str) -> str:
    host = re.sub(r"^https?://(www\.)?", "", url.lower()).split("/")[0]
    return {"github.com": "GitHub", "linkedin.com": "LinkedIn", "gitlab.com": "GitLab"}.get(host, "Website")


def _said(line: str, cv: dict) -> bool:
    """A typed experience line that only repeats a role or project already on the CV (don't list it twice)."""
    t = line.lower()
    names = [x.get(k, "") for x in cv.get("experience", []) if not x.get("typed") for k in ("org", "title")] + [x.get("name", "") for x in cv.get("projects", [])]
    return any(len(n) > 4 and n.lower() in t for n in names)


def from_cv(S: dict) -> dict:
    p, v = S["profile"], S["v2"]
    cv = p.get("cv") or {}
    pr = v.get("prefs") or {}
    links = [l for l in cv.get("links", []) if isinstance(l, str)] + [l for l in (pr.get("links") or {}).values() if l]
    links = [l if re.match(r"https?://", l) else "https://" + l for l in dict.fromkeys(links)]
    city = cv.get("location") or ""
    r = {
        "basics": {"name": cv.get("name", ""), "label": (pr.get("roles") or [""])[0], "email": cv.get("email", ""),
                   "phone": cv.get("phone", ""), "url": next((l for l in links if _network(l) == "Website"), ""), "summary": "",
                   "location": {"city": city}, "profiles": [{"network": _network(l), "url": l} for l in links if _network(l) != "Website"]},
        "work": [{"name": e.get("org", ""), "position": e.get("title", ""), "startDate": _dates(e.get("dates", ""))[0],
                  "endDate": _dates(e.get("dates", ""))[1], "highlights": e.get("bullets", [])} for e in cv.get("experience", [])
                 if not (e.get("typed") and _said(e.get("title", ""), cv))],
        "education": [{"institution": e.get("school", ""), "studyType": e.get("degree", ""), "startDate": _dates(e.get("dates", ""))[0],
                       "endDate": _dates(e.get("dates", ""))[1], "courses": [e["details"]] if e.get("details") else []}
                      for e in cv.get("education", [])],
        "projects": [{"name": x.get("name", ""), "highlights": x.get("bullets", []), "keywords": x.get("tech", [])}
                     for x in cv.get("projects", [])],
        "skills": [{"name": "Skills", "keywords": [nice(s) for s in sorted(p["skills"])] + list(cv.get("other_skills", []))}],
        "certificates": [{"name": c} for c in cv.get("certifications", [])],
        "languages": [{"language": l} for l in cv.get("languages", [])],
    }
    for pj in v.get("projects", []):
        if pj.get("status") in ("published", "done") and pj.get("repo_url"):
            r["projects"].append({"name": pj["title"], "description": pj.get("cv_line", ""), "url": pj.get("pages_url") or pj["repo_url"],
                                  "keywords": pj["skills"]})
    _trim(r)
    return validate(r)


def _trim(r: dict) -> None:
    """Fit model/CV text into the schema limits instead of failing on one long line."""
    def walk(x, shape):
        if isinstance(shape, tuple):
            return str(x if x is not None else "")[:shape[1]]
        if isinstance(shape, list):
            return [walk(i, shape[0]) for i in (x or [])[:MAX_ITEMS]]
        return {k: walk((x or {}).get(k), s) for k, s in shape.items()}
    r.update(walk(r, SHAPE))


def get_resume(S: dict) -> dict:
    if not S["v2"].get("resume"):
        S["v2"]["resume"] = from_cv(S)
    return S["v2"]["resume"]


def add_project(S: dict, pj: dict) -> None:
    r = S["v2"].get("resume")
    if r and not any(x.get("url") in (pj.get("repo_url"), pj.get("pages_url")) for x in r["projects"]):
        r["projects"].append({"name": pj["title"], "description": pj.get("cv_line", ""), "url": pj.get("pages_url") or pj["repo_url"],
                              "startDate": "", "endDate": "", "highlights": [], "keywords": pj["skills"]})


# ---------------------------------------------------------------- optional photo
def _img_size(data: bytes) -> tuple[int, int] | None:
    """(width, height) of a PNG or JPEG read from its header, without decoding, so a decompression bomb is refused early."""
    if data[:8] == b"\x89PNG\r\n\x1a\n" and data[12:16] == b"IHDR":
        return int.from_bytes(data[16:20], "big"), int.from_bytes(data[20:24], "big")
    if data[:3] != b"\xff\xd8\xff":
        return None
    i = 2
    while i + 9 < len(data) and data[i] == 0xFF:
        mk = data[i + 1]
        if mk == 0xFF or mk == 0x01 or 0xD0 <= mk <= 0xD8:  # fill byte or a marker without a length
            i += 1 if mk == 0xFF else 2
            continue
        if 0xC0 <= mk <= 0xCF and mk not in (0xC4, 0xC8, 0xCC):  # start of frame: height, then width
            return int.from_bytes(data[i + 7:i + 9], "big"), int.from_bytes(data[i + 5:i + 7], "big")
        i += 2 + int.from_bytes(data[i + 2:i + 4], "big")
    return None


def clean_photo(data: bytes) -> bytes:
    """An upload -> a 4:5 portrait JPEG (centred crop, a little above the middle where faces sit). Re-encoding drops
    any metadata (EXIF location etc.) and anything that isn't a plain image. Raises ValueError for the user."""
    if len(data) > PHOTO_MAX:
        raise ValueError("That photo is too large (max 3 MB).")
    size = _img_size(data)
    if not size:
        raise ValueError("Please use a JPG or PNG photo.")
    w, h = size
    if min(w, h) < 64 or max(w, h) > 8000 or w * h > 40_000_000:
        raise ValueError("Please use a photo between 64 and 8000 pixels on each side.")
    try:
        with pymupdf.open(stream=data, filetype="png" if data[:1] == b"\x89" else "jpeg") as doc:
            R = doc[0].rect
            cw = min(R.width, R.height * 0.8)
            ch = cw / 0.8
            x0, y0 = (R.width - cw) / 2, (R.height - ch) * 0.3
            z = PHOTO_W / cw
            pix = doc[0].get_pixmap(matrix=pymupdf.Matrix(z, z), clip=pymupdf.Rect(x0, y0, x0 + cw, y0 + ch), alpha=False)
            return pix.tobytes("jpeg", jpg_quality=88)
    except Exception:  # noqa: BLE001  a corrupt or disguised file
        raise ValueError("That file couldn't be read as a photo. Please use a JPG or PNG.")


def _photo(r: dict) -> bytes | None:
    """The photo's bytes, if the resume has one. meta.photo is "<session>/<file>" under agent.OUT, set only by the server."""
    p = (r.get("meta") or {}).get("photo")
    if not p:
        return None
    f = (agent.OUT / p).resolve()
    return f.read_bytes() if f.is_file() and f.parent.parent == agent.OUT.resolve() else None


# ---------------------------------------------------------------- checks before export (code, not AI)
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
PHONE = re.compile(r"^\+?[\d\s().-]+$")
URL_RE = re.compile(r"^(https?://)?([\w-]+\.)+[a-z]{2,}(:\d+)?(/\S*)?$", re.I)
DATE_RE = re.compile(r"^(\d{4}(-\d{1,2})?|\d{1,2}/\d{4}|(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?,?\s+\d{4}"
                     r"|present|current|now|ongoing|expected\s+.+)$", re.I)  # same rules as the editor (Cv.tsx)
PLACEHOLDER = re.compile(r"lorem ipsum|\byour (name|email|phone|company|role|university|school)\b|\bTODO\b|\bTBD\b|\bX{3,}\b|\bplaceholder\b"
                         r"|[\[<{](your|insert|add|company|name|date|role|title|number|x+|\.\.\.|…)[^\]>}]*[\]>}]", re.I)  # high precision only: it blocks export
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
HEADS = {"work": "position", "education": "institution", "projects": "name", "skills": "name", "languages": "language", "certificates": "name"}
FIELDS = {"date": {"work": ("startDate", "endDate"), "education": ("startDate", "endDate"), "projects": ("startDate", "endDate"), "certificates": ("date",)},
          "url": {"projects": ("url",), "certificates": ("url",)}}
LONG_LINE = 220  # characters: about three printed lines; split or tighten it


def _ym(s: str, end: bool) -> tuple[int, int] | None:
    s = s.strip().lower()
    if re.match(r"(present|current|now|ongoing)$", s):
        return (9999, 12)
    y = re.search(r"\b(19|20)\d{2}\b", s)
    if not y:
        return None
    m = re.match(r"\d{4}-(\d{1,2})$", s) or re.match(r"(\d{1,2})/\d{4}$", s)
    mon = int(m.group(1)) if m else next((i + 1 for i, n in enumerate(MONTHS) if s.startswith(n)), 12 if end else 1)
    return (int(y.group(0)), mon)


def check(r: dict) -> list[dict]:
    """Problems to fix before export. level "error" blocks export, "warning" doesn't. id is the editor field's id
    (Cv.tsx), section the editor section to open. Pure code over the resume, so it is cheap enough for every state()."""
    out: list[dict] = []
    add = lambda level, section, id_, msg: out.append({"level": level, "section": section, "id": id_, "msg": msg})  # noqa: E731
    b = r["basics"]
    name, email, phone, url = (b.get(k, "").strip() for k in ("name", "email", "phone", "url"))
    if not name:
        add("error", "basics", "b-name", "Add your full name.")
    if not email:
        add("error", "basics", "b-email", "Add an email address so recruiters can reach you.")
    elif not EMAIL.match(email):
        add("error", "basics", "b-email", f"“{email[:40]}” isn't a valid email address.")
    digits = len(re.sub(r"\D", "", phone))
    if not phone:
        add("warning", "basics", "b-phone", "No phone number: most Malaysian recruiters call first.")
    elif not PHONE.match(phone) or not 7 <= digits <= 15:
        add("error", "basics", "b-phone", "The phone number should be 7-15 digits (e.g. +60 12-345 6789).")
    if url and not URL_RE.match(url):
        add("error", "basics", "b-url", "The website isn't a valid web address.")
    for k, txt in (("b-name", name), ("b-label", b.get("label", "")), ("b-sum", b.get("summary", ""))):
        if PLACEHOLDER.search(txt):
            add("error", "summary" if k == "b-sum" else "basics", k, f"Placeholder text left in: “{PLACEHOLDER.search(txt).group(0)[:30]}”.")
    if not b.get("summary", "").strip():
        add("warning", "summary", "b-sum", "No summary: one or two lines on who you are and what you're after.")
    elif len(b["summary"]) > 600:
        add("warning", "summary", "b-sum", f"The summary is long ({len(b['summary'].split())} words); recruiters skim, so aim for 50.")
    if not any(r.get(k) for k in ("work", "projects", "education")):
        add("error", "work", "", "Your CV has no experience, projects or education yet.")
    if not r.get("education"):
        add("warning", "education", "", "No education listed: students are usually screened on it first.")
    if not any(k for s in r.get("skills", []) for k in s.get("keywords", []) if k.strip()):
        add("warning", "skills", "", "No skills listed: hiring software matches on them.")
    for sec, head in HEADS.items():
        title = HEADINGS[sec].rstrip("s").lower()
        for i, x in enumerate(r.get(sec) or []):
            label = (x.get(head) or "").strip()
            where = f"{HEADINGS[sec]} {i + 1}" + (f" ({label[:30]})" if label else "")
            if not label:
                add("error", sec, f"{sec}-{i}-{head}", f"{where}: this {title} needs a name.")
            for f in FIELDS["date"].get(sec, ()):
                if x.get(f, "").strip() and not DATE_RE.match(x[f].strip()):
                    add("error", sec, f"{sec}-{i}-{f}", f"{where}: “{x[f][:20]}” isn't a date like Jun 2025, 2025-06 or Present.")
            for f in FIELDS["url"].get(sec, ()):
                if x.get(f, "").strip() and not URL_RE.match(x[f].strip()):
                    add("error", sec, f"{sec}-{i}-{f}", f"{where}: the link isn't a valid web address.")
            s, e = _ym(x.get("startDate", ""), False), _ym(x.get("endDate", ""), True)
            if s and e and e < s and x["startDate"].strip().lower() not in ("present", "current", "now", "ongoing"):
                add("error", sec, f"{sec}-{i}-endDate", f"{where}: the end date is before the start date.")
            texts = [v for v in x.values() if isinstance(v, str)] + [h for v in x.values() if isinstance(v, list) for h in v]
            hit = next((PLACEHOLDER.search(t) for t in texts if PLACEHOLDER.search(t)), None)
            if hit:
                add("error", sec, f"{sec}-{i}-{head}", f"{where}: placeholder text left in: “{hit.group(0)[:30]}”.")
            long = [h for h in x.get("highlights", []) if len(h) > LONG_LINE]
            if long:
                add("warning", sec, f"{sec}-{i}-highlights", f"{where}: {len(long)} bullet{'s are' if len(long) > 1 else ' is'} over {LONG_LINE} characters; split or tighten.")
            if sec == "work" and label and not any(h.strip() for h in x.get("highlights", [])) and not x.get("summary", "").strip():
                add("warning", sec, f"{sec}-{i}-highlights", f"{where}: add 1-3 bullets on what you did and the result.")
    for msg in (r.get("meta") or {}).get("ats_issues") or []:
        add("warning", "ats", "", f"Last ATS check: {msg}")
    return out


def cv_check(r: dict | None) -> dict | None:
    """The summary state() sends: counts plus the list (errors first)."""
    if not r:
        return None
    iss = sorted(check(r), key=lambda x: x["level"] != "error")
    n = sum(x["level"] == "error" for x in iss)
    return {"errors": n, "warnings": len(iss) - n, "issues": iss}


# ---------------------------------------------------------------- HTML (shared by preview and PDF)
_FONT_CACHE: dict[str, tuple[Path, tuple] | None] = {}


def font_files(name: str) -> tuple[Path, tuple] | None:
    """(folder, file names) of a font on this machine, or None to fall back to PyMuPDF's built-in fonts (e.g. in Docker)."""
    if name not in _FONT_CACHE:
        _FONT_CACHE[name] = None
        for files in FONTS[name][2]:
            for root in FONT_DIRS:
                hits = list(root.rglob(files[0]))[:1] if root.is_dir() and root.name != "Fonts" else [root / files[0]]
                if hits and hits[0].is_file() and (hits[0].parent / files[1]).is_file():
                    _FONT_CACHE[name] = (hits[0].parent, files)
                    break
            if _FONT_CACHE[name]:
                break
    return _FONT_CACHE[name]


def _mix(hex_: str, other: str, t: float) -> str:
    a, b = (tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in (hex_, other))
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(a, b))


BASE_CSS = """body { margin: 0; font-family: $font; font-size: ${size}pt; line-height: $lh; color: #1f2328; }
h1, h2, p, ul { margin: 0; padding: 0; }
ul { padding-left: 13pt; margin-top: 1pt; }
li { margin: 0 0 ${li}pt 0; }
.item { margin: 0 0 ${gap}pt 0; }
.sub { color: #57606a; }
.date, .c { white-space: nowrap; }
.skill { margin: 0 0 ${li}pt 0; }
.photo { margin: 0 0 ${half}pt 0; }
table.hrow { width: 100%; border-collapse: collapse; } table.hrow td { padding: 0; vertical-align: middle; } td.ph { text-align: right; padding-left: 12pt; }
"""
PDF_CSS = "table.row { width: 100%; border-collapse: collapse; } table.row td { padding: 0; vertical-align: top; } td.date { text-align: right; padding-left: 12pt; }"
PREVIEW_CSS = ".row { display: flex; justify-content: space-between; align-items: baseline; gap: 12pt; } .row .date { flex: none; }"


def _css(meta: dict, for_pdf: bool) -> str:
    size, sp, t, accent = float(meta["size"]), float(meta["spacing"]), meta["template"], meta["accent"]
    name = OLD_FONTS.get(meta["font"], meta["font"]) if OLD_FONTS.get(meta["font"], meta["font"]) in FONTS else "Arial"
    face, font = "", FONTS[name][0]
    if for_pdf:
        found = font_files(name)
        font = "ResumeFont" if found else FONTS[name][1]
        if found:
            for f, extra in zip(found[1], ("", "font-weight: bold;", "font-style: italic;", "font-weight: bold; font-style: italic;")):
                if f:
                    face += f"@font-face {{ font-family: ResumeFont; src: url({f}); {extra} }}\n"
    mx, my = MARGINS[t]
    z = {f"s{k}": f"{size * k / 100:.1f}" for k in (85, 92, 100, 108, 115, 125, 140, 200, 220, 240)}
    v = dict(font=font, size=f"{size:g}", lh=f"{1.32 * sp:.2f}", gap=f"{7 * sp:.1f}", half=f"{3.5 * sp:.1f}", li=f"{1.2 * sp:.1f}",
             sec=f"{13 * sp:.1f}", accent=accent, tint=_mix(accent, "#ffffff", 0.9), soft=_mix(accent, "#ffffff", 0.72),
             dark=_mix(accent, "#000000", 0.25), deep=_mix(accent, "#0b0d12", 0.88), mx=f"{mx}", my=f"{my}", **z)
    css = Template(BASE_CSS + (TEMPLATES_DIR / f"{t}.css").read_text(encoding="utf-8")).substitute(v)
    return face + css + (PDF_CSS if for_pdf else PREVIEW_CSS)


def bare(url: str) -> str:
    """How a link is printed: no scheme, no www, no trailing slash (an ATS still reads it as a link)."""
    return re.sub(r"^https?://(www\.)?", "", url or "").rstrip("/")


def body_html(r: dict, pdf: bool = False, part: str = "") -> str:
    """One reading order for every design: header, then each section top to bottom. Dates sit on the right of their
    title row; the PDF does that with a borderless two-cell row (an ATS reads it as 'title  date'), the browser with flex.
    Split designs (studio) have two parts: part="side" (contact + SIDE sections) and part="main" (name + the rest)."""
    e = html.escape
    b, m = r["basics"], r["meta"]
    t = m["template"]
    if t in SPLIT and not part:  # the browser preview: both columns side by side
        return f'<div class="cols"><div class="col-side">{body_html(r, pdf, "side")}</div><div class="col-main">{body_html(r, pdf, "main")}</div></div>'
    joined = lambda *xs, s=", ": s.join(x for x in xs if x)  # noqa: E731
    dates = lambda x: " – ".join(d for d in (x.get("startDate"), x.get("endDate")) if d)  # noqa: E731
    ul = lambda xs: "<ul>" + "".join(f"<li>{e(x)}</li>" for x in xs if x) + "</ul>" if any(xs) else ""  # noqa: E731
    sub = lambda s: f'<p class="sub">{e(s)}</p>' if s else ""  # noqa: E731
    up = lambda tag, s: s.upper() if pdf and tag in UPPER.get(t, ()) else s  # noqa: E731

    def row(main: str, d: str) -> str:
        if part == "side":  # too narrow for a date on the right: it goes underneath
            return f'<p class="t"><b>{e(main)}</b></p>{f"<p class=date>{e(d)}</p>" if d else ""}'
        if pdf:
            return (f'<table class="row"><tr><td class="t"><b>{e(main)}</b></td>'
                    f'{f"<td class=date>{e(d)}</td>" if d else ""}</tr></table>')
        return f'<div class="row"><b class="t">{e(main)}</b>{f"<span class=date>{e(d)}</span>" if d else ""}</div>'
    contact = [b["email"], b["phone"], joined(b["location"].get("city"), b["location"].get("countryCode")), bare(b["url"]),
               *[bare(p["url"]) for p in b["profiles"]]]
    sep = e(SEPARATORS.get(t, " | "))
    ph, pic = _photo(r), ""
    if ph:  # optional photo: top of the sidebar, centred above the name, or right of the header (a two-cell row, like dates)
        w = PHOTO_PT.get(t, 64)
        src = "photo.jpg" if pdf else "data:image/jpeg;base64," + base64.b64encode(ph).decode()
        pic = f'<img class="pic" src="{src}" alt="" style="width:{w}pt;height:{w * 1.25:g}pt"/>'
    if part == "side":
        h = [f'<div class="side">{f"<p class=photo>{pic}</p>" if pic else ""}<div class="sec"><h2>{up("h2", "Contact")}</h2>'
             + "".join(f'<p class="c">{e(c)}</p>' for c in contact if c) + "</div>"]
    else:
        top = "".join([f'<h1>{e(up("h1", b["name"] or "Your Name"))}</h1>',
                       f'<p class="label">{e(b["label"])}</p>' if b["label"] else "",
                       "" if part else f'<p class="contact">{sep.join(f"<span class=c>{e(c)}</span>" for c in contact if c)}</p>'])
        if pic and not part:
            top = (f'<p class="photo">{pic}</p>{top}' if t in CENTRED
                   else f'<table class="hrow"><tr><td>{top}</td><td class="ph" style="width:{PHOTO_PT.get(t, 64) + 14}pt">{pic}</td></tr></table>')
        h = [f'<div class="head">{top}</div><div class="main">']
    for sec in m["sections"]:
        if part and (sec in SIDE) != (part == "side"):
            continue
        items = r.get(sec)
        if sec == "summary":
            if b["summary"]:
                h.append(f'<div class="sec"><h2>{up("h2", "Summary")}</h2><p class="summary">{e(b["summary"])}</p></div>')
            continue
        if not items:
            continue
        h.append(f'<div class="sec"><h2>{up("h2", HEADINGS[sec])}</h2>')
        for x in items:
            if sec == "work":
                if m["template"] == "compact":
                    h.append(f'<div class="item">{row(joined(x["position"], x["name"], s=" — "), dates(x))}{sub(x["location"])}')
                else:
                    h.append(f'<div class="item">{row(x["position"] or x["name"], dates(x))}{sub(joined(x["name"] if x["position"] else "", x["location"]))}')
                h.append(f'{"<p>" + e(x["summary"]) + "</p>" if x["summary"] else ""}{ul(x["highlights"])}</div>')
            elif sec == "projects":
                h.append(f'<div class="item">{row(x["name"], dates(x))}{sub(bare(x["url"]))}{"<p>" + e(x["description"]) + "</p>" if x["description"] else ""}'
                         f'{ul(x["highlights"])}{"<p class=tools><i>Tools:</i> " + e(", ".join(x["keywords"])) + "</p>" if x["keywords"] else ""}</div>')
            elif sec == "education":
                degree = joined(x["studyType"], x["area"], s=" in ")
                if m["template"] == "compact":
                    h.append(f'<div class="item">{row(joined(degree, x["institution"], s=" — "), dates(x))}')
                else:
                    h.append(f'<div class="item">{row(degree or x["institution"], dates(x))}{sub(x["institution"] if degree else "")}')
                h.append(f'{"<p>" + e(x["score"]) + "</p>" if x["score"] else ""}{ul(x["courses"])}</div>')
            elif sec == "skills" and t in CHIPS:  # tags; the no-break spaces pad each tag (MuPDF has no inline padding)
                name = "" if x["name"].lower() in ("skills", "") else f'<p class="t"><b>{e(x["name"])}</b></p>'
                h.append(f'{name}<p class="chips">{" ".join(f"<span class=chip>&#160;{e(k)}&#160;</span>" for k in x["keywords"] if k)}</p>')
            elif sec == "skills":
                name = "" if x["name"].lower() in ("skills", "") else f"<b>{e(x['name'])}:</b> "
                h.append(f'<p class="skill">{name}{e(", ".join(k for k in x["keywords"] if k))}</p>')
            elif sec == "certificates":
                h.append(f'<p class="skill"><b>{e(x["name"])}</b>{e(", " + joined(x["issuer"], x["date"])) if x["issuer"] or x["date"] else ""}</p>')
            elif sec == "languages":
                h.append(f'<p class="skill"><b>{e(x["language"])}</b>{e(" — " + x["fluency"]) if x["fluency"] else ""}</p>')
        h.append("</div>")
    return "".join(h) + "</div>"


def preview_html(r: dict) -> str:
    t = r["meta"]["template"]
    mx, my = MARGINS[t]
    pad = f"0 0 {my}pt" if t in BLEED else "0" if t in SPLIT else f"{my}pt {mx}pt"
    page = ("html{background:#e9eaee}body{background:#fff;width:210mm;min-height:297mm;margin:16px auto;"
            f"padding:{pad};box-sizing:border-box;box-shadow:0 1px 3px rgba(0,0,0,.08),0 8px 28px rgba(0,0,0,.10)}}")
    return (f"<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>{html.escape(r['basics']['name'] or 'Resume')}</title>"
            f"<style>{_css(r['meta'], False)}{page}</style></head><body>{body_html(r)}</body></html>")


def render(r: dict, out_base: Path) -> dict:
    """PDF (same HTML and CSS as the preview, fonts embedded when the machine has them) and DOCX. Returns the file names."""
    pdf, dx = out_base.with_suffix(".pdf"), out_base.with_suffix(".docx")
    pdf.write_bytes(pdf_bytes(r))
    _docx(r, dx)
    return {"pdf": pdf.name, "docx": dx.name}


def pdf_bytes(r: dict) -> bytes:
    """The PDF in memory. One flow per page for most designs; split designs place a sidebar flow and a main flow on
    each page (side first, so that is the order an ATS reads), then tint the sidebar behind the text."""
    m, t = r["meta"], r["meta"]["template"]
    found = font_files(OLD_FONTS.get(m["font"], m["font"])) if OLD_FONTS.get(m["font"], m["font"]) in FONTS else None
    css = _css(m, True)
    arch, ph = pymupdf.Archive(), _photo(r)
    if found:
        arch.add(str(found[0]))
    if ph:
        arch.add((ph, "photo.jpg"))
    story = lambda part: pymupdf.Story(html=body_html(r, True, part), user_css=css, archive=arch if found or ph else None)  # noqa: E731
    buf = io.BytesIO()  # in memory: on Windows the writer keeps a file locked until it is garbage-collected
    writer = pymupdf.DocumentWriter(buf)
    mx, my = MARGINS[t]
    rect = pymupdf.paper_rect("a4")
    sw = round(rect.width * SIDE_W)
    if t in SPLIT:
        flows = [(story("side"), lambda first: pymupdf.Rect(SIDE_PAD, my, sw - SIDE_PAD, rect.height - my)),
                 (story("main"), lambda first: pymupdf.Rect(sw + mx, my, rect.width - mx, rect.height - my))]
    else:
        bleed = t in BLEED
        flows = [(story(""), lambda first: rect + (0 if bleed else mx, 0 if bleed and first else my, 0 if bleed else -mx, -my))]
    more, first, pages = [True] * len(flows), True, 0
    while any(more) and pages < 12:  # ponytail: 12 pages is far past any CV; it only stops a runaway layout
        dev = writer.begin_page(rect)
        for i, (st, where) in enumerate(flows):
            if more[i]:
                more[i], _ = st.place(where(first))
                st.draw(dev)
        writer.end_page()
        first, pages = False, pages + 1
    writer.close()
    with pymupdf.open(stream=buf.getvalue(), filetype="pdf") as doc:
        if t in SPLIT:
            tint = tuple(int(_mix(m["accent"], "#ffffff", 0.9)[i:i + 2], 16) / 255 for i in (1, 3, 5))
            for pg in doc:
                pg.draw_rect(pymupdf.Rect(0, 0, sw, rect.height), color=None, fill=tint, overlay=False)
        if found:  # embedded system font: keep only the glyphs used, then make its text layer plain
            try:
                doc.subset_fonts()
            except Exception:  # noqa: BLE001  a bigger file is fine; a failed render is not
                pass
            _fix_text_layer(doc)
        doc.set_metadata({"title": f"{r['basics']['name'] or 'Resume'} – Resume", "author": r["basics"]["name"], "creator": "JIA"})
        return doc.tobytes(garbage=3, deflate=True)


FIX_UNI = {0x00AD: "-", 0x2010: "-", 0x2011: "-", 0x00A0: " ", 0xFB00: "ff", 0xFB01: "fi", 0xFB02: "fl", 0xFB03: "ffi", 0xFB04: "ffl"}


def _uni(h: str) -> str:
    """A ToUnicode destination: UTF-16BE, or (as MuPDF writes past U+FFFF) a bare code point."""
    return bytes.fromhex(h).decode("utf-16-be", "replace") if len(h) % 4 == 0 and len(h) > 4 else chr(int(h, 16))


def _fix_text_layer(doc) -> None:
    """Embedded fonts share one glyph between '-' and the soft hyphen, and between space and no-break space, and MuPDF's
    ToUnicode map picks the odd one; ligatures come out as one character. Rewrite each map so the text an ATS
    extracts is plain: '-', ' ', 'fi'."""
    for x in range(1, doc.xref_length()):
        tu = doc.xref_get_key(x, "ToUnicode")
        if tu[0] != "xref":
            continue
        ref = int(tu[1].split()[0])
        cmap = doc.xref_stream(ref).decode("latin-1")
        m: dict[int, str] = {}
        for blk in re.findall(r"beginbfrange(.*?)endbfrange", cmap, re.S):
            for lo, hi, dst in re.findall(r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>", blk):
                base = _uni(dst)
                for i in range(int(hi, 16) - int(lo, 16) + 1):
                    m[int(lo, 16) + i] = base[:-1] + chr(ord(base[-1]) + i)
        for blk in re.findall(r"beginbfchar(.*?)endbfchar", cmap, re.S):
            for src, dst in re.findall(r"<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>", blk):
                m[int(src, 16)] = _uni(dst)
        if not m or not any(ord(c) in FIX_UNI for v in m.values() for c in v):
            continue
        pairs = [(k, "".join(FIX_UNI.get(ord(c), c) for c in v)) for k, v in sorted(m.items())]
        body = "".join(f"{len(chunk)} beginbfchar\n" + "".join(f"<{k:04x}> <{v.encode('utf-16-be').hex()}>\n" for k, v in chunk) + "endbfchar\n"
                       for chunk in (pairs[i:i + 100] for i in range(0, len(pairs), 100)))
        head, tail = cmap.split("endcodespacerange", 1)[0] + "endcodespacerange\n", "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n"
        doc.update_stream(ref, (head + body + tail).encode("latin-1"))


def _p_border(p, side: str, size_pt: float, color: str, space: int = 1) -> None:
    ppr = p._p.get_or_add_pPr()
    bdr = ppr.find(qn("w:pBdr"))
    if bdr is None:
        bdr = OxmlElement("w:pBdr")
        ppr.append(bdr)
    el = OxmlElement(f"w:{side}")
    for k, val in (("val", "single"), ("sz", str(int(size_pt * 8))), ("space", str(space)), ("color", color.lstrip("#"))):
        el.set(qn(f"w:{k}"), val)
    bdr.append(el)


def _p_shade(p, fill: str) -> None:
    el = OxmlElement("w:shd")
    for k, val in (("val", "clear"), ("color", "auto"), ("fill", fill.lstrip("#"))):
        el.set(qn(f"w:{k}"), val)
    p._p.get_or_add_pPr().append(el)


def _docx(r: dict, path: Path) -> None:
    """The Word twin of each design: same header treatment, heading style, right-aligned dates (a right tab stop),
    real bullets and Heading styles, so it stays ATS-friendly."""
    m, b, t = r["meta"], r["basics"], DOCX_AS.get(r["meta"]["template"], r["meta"]["template"])
    size, accent = float(m["size"]), m["accent"]
    font = OLD_FONTS.get(m["font"], m["font"])
    rgb = lambda h: RGBColor.from_string(h.lstrip("#").upper())  # noqa: E731
    d = docx.Document()
    sec = d.sections[0]
    sec.page_width, sec.page_height = Mm(210), Mm(297)
    mx, my = MARGINS[t]
    sec.left_margin = sec.right_margin = Pt(mx)
    sec.top_margin = sec.bottom_margin = Pt(my)
    width = Mm(210) - Pt(2 * mx)
    st = d.styles["Normal"]
    st.font.name, st.font.size = font, Pt(size)
    if st.element.rPr is not None and st.element.rPr.rFonts is not None:
        st.element.rPr.rFonts.set(qn("w:eastAsia"), font)
    st.paragraph_format.space_after, st.paragraph_format.line_spacing = Pt(0), 1.1 * float(m["spacing"])
    centred = t in ("classic", "elegant")

    def para(text="", *, bold=False, italic=False, color=None, pt=None, align=None, caps=False, after=0.0, style=None):
        p = d.add_paragraph(style=style)
        p.paragraph_format.space_after = Pt(after)
        if align:
            p.alignment = align
        if text:
            run = p.add_run(text)
            run.bold, run.italic, run.font.all_caps = bold, italic, caps
            if color:
                run.font.color.rgb = rgb(color)
            if pt:
                run.font.size = Pt(pt)
        return p
    # header
    ink = "#ffffff" if t == "modern" else accent if t == "compact" else "#1f2328"
    align = WD_ALIGN_PARAGRAPH.CENTER if centred else None
    contact = SEPARATORS[t].join(c for c in [b["email"], b["phone"], ", ".join(x for x in (b["location"].get("city"), b["location"].get("countryCode")) if x),
                                            bare(b["url"]), *[bare(p["url"]) for p in b["profiles"]]] if c)
    ph = _photo(r)
    lines = []
    if ph:  # optional photo on its own line above the name (Word has no reliable float), centred like the header
        pp = para(align=align or WD_ALIGN_PARAGRAPH.LEFT, after=4)
        pp.add_run().add_picture(io.BytesIO(ph), width=Pt(PHOTO_PT.get(r["meta"]["template"], 64)))
        lines.append(pp)
    lines += [para(b["name"] or "Your Name", bold=t != "elegant", color=ink, pt=size * (2.4 if t == "elegant" else 2.2 if t != "compact" else 2.0),
                  align=align)]
    if b["label"]:
        lines.append(para(b["label"], italic=t == "elegant", bold=t == "modern", color="#ffffff" if t == "modern" else accent if t != "compact" else "#57606a",
                          pt=size * 1.15, align=align))
    lines.append(para(contact, color=_mix(accent, "#ffffff", 0.8) if t == "modern" else "#57606a", pt=size * 0.92, align=align, after=10))
    if t == "modern":
        for p in lines:
            _p_shade(p, accent)
    elif t == "compact":
        _p_border(lines[-1], "bottom", 2, accent, 4)
    elif t == "elegant":
        _p_border(lines[-1], "bottom", 0.75, accent, 6)

    def head(text):
        hd = d.add_heading(level=1)
        hd.paragraph_format.space_before, hd.paragraph_format.space_after = Pt(12 * float(m["spacing"])), Pt(4)
        if t == "elegant":
            hd.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = hd.add_run(text)
        run.font.name, run.font.all_caps, run.bold = font, t != "classic", t != "elegant"
        run.font.size = Pt(size * (1.0 if t == "compact" else 1.15))
        run.font.color.rgb = rgb("#1f2328" if t == "classic" else accent)
        if t == "classic":
            _p_border(hd, "bottom", 1.5, "#1f2328")
        elif t == "modern":
            _p_shade(hd, _mix(accent, "#ffffff", 0.9))
            _p_border(hd, "left", 3, accent, 4)
        elif t == "compact":
            _p_border(hd, "bottom", 0.5, "#d0d7de")

    def item(title, when, subline, lines):
        p = para(after=0)
        p.paragraph_format.tab_stops.add_tab_stop(width, WD_TAB_ALIGNMENT.RIGHT)
        p.add_run(title).bold = True
        if when:
            run = p.add_run("\t" + when)
            run.italic = t == "elegant"
            run.font.color.rgb = rgb(accent if t == "modern" else "#57606a")
        if subline:
            para(subline, italic=t in ("classic", "elegant"), color="#57606a")
        for ln in lines:
            if ln:
                para(ln, style="List Bullet")
        d.paragraphs[-1].paragraph_format.space_after = Pt(6 * float(m["spacing"]))
    joined = lambda *xs, s=", ": s.join(x for x in xs if x)  # noqa: E731
    dates = lambda x: " – ".join(v for v in (x.get("startDate"), x.get("endDate")) if v)  # noqa: E731
    for s in m["sections"]:
        if s == "summary":
            if b["summary"]:
                head("Summary")
                para(b["summary"])
            continue
        if not r.get(s):
            continue
        head(HEADINGS[s])
        for x in r[s]:
            if s == "work":
                title, sub = ((joined(x["position"], x["name"], s=" — "), x["location"]) if t == "compact"
                              else (x["position"] or x["name"], joined(x["name"] if x["position"] else "", x["location"])))
                item(title, dates(x), sub, ([x["summary"]] if x["summary"] else []) + x["highlights"])
            elif s == "projects":
                item(x["name"], dates(x), bare(x["url"]), [x["description"], *x["highlights"], "Tools: " + ", ".join(x["keywords"]) if x["keywords"] else ""])
            elif s == "education":
                degree = joined(x["studyType"], x["area"], s=" in ")
                title, sub = ((joined(degree, x["institution"], s=" — "), "") if t == "compact"
                              else (degree or x["institution"], x["institution"] if degree else ""))
                item(title, dates(x), sub, [x["score"], *x["courses"]])
            else:
                p = para(after=1.5)
                lead, rest = {"skills": ("" if x.get("name", "").lower() in ("skills", "") else x["name"] + ": ", ", ".join(k for k in x.get("keywords", []) if k)),
                              "certificates": (x.get("name", ""), ", " + joined(x.get("issuer", ""), x.get("date", "")) if x.get("issuer") or x.get("date") else ""),
                              "languages": (x.get("language", ""), " — " + x["fluency"] if x.get("fluency") else "")}[s]
                if lead:
                    p.add_run(lead).bold = True
                p.add_run(rest)
    d.core_properties.title, d.core_properties.author = f"{b['name'] or 'Resume'} – Resume", b["name"]
    d.save(path)


# ---------------------------------------------------------------- tailoring (no-invention guard from cv.py)
def to_cv(r: dict) -> dict:
    """The resume in cv.py's shape, so tailor() works on the user's edited version."""
    b = r["basics"]
    dates = lambda x: " - ".join(v for v in (x.get("startDate"), x.get("endDate")) if v)  # noqa: E731
    return {"name": b["name"], "email": b["email"], "phone": b["phone"], "location": b["location"].get("city", ""),
            "summary": b["summary"],
            "experience": [{"title": w["position"], "org": w["name"], "dates": dates(w), "bullets": w["highlights"]} for w in r["work"]],
            "projects": [{"name": p["name"], "bullets": ([p["description"]] if p["description"] else []) + p["highlights"],
                          "tech": p["keywords"]} for p in r["projects"]],
            "education": [{"school": e["institution"], "degree": e["studyType"], "dates": dates(e), "details": ", ".join(e["courses"])}
                          for e in r["education"]],
            "skills": [k for s in r["skills"] for k in s["keywords"]]}


def merge_tailored(r: dict, t: dict, removed: list[str], job_id: str) -> dict:
    new = copy.deepcopy(r)
    if t.get("summary"):
        new["basics"]["summary"] = t["summary"]
    if t.get("experience"):
        old = {(w["position"].lower(), w["name"].lower()): w for w in r["work"]}
        new["work"] = []
        for x in t["experience"]:
            o = old.get((str(x.get("title", "")).lower(), str(x.get("org", "")).lower())) or {}
            s, e = _dates(x.get("dates", "")) if x.get("dates") else (o.get("startDate", ""), o.get("endDate", ""))
            new["work"].append({"name": x.get("org", ""), "position": x.get("title", ""), "startDate": s, "endDate": e,
                                "highlights": x.get("bullets", []), "summary": "", "url": o.get("url", ""), "location": o.get("location", "")})
    if t.get("projects"):
        old = {p["name"].lower(): p for p in r["projects"]}
        seen, out = set(), []
        for x in t["projects"]:
            o = old.get(str(x.get("name", "")).lower(), {})
            seen.add(str(x.get("name", "")).lower())
            out.append({**o, "name": x.get("name", ""), "description": "" if o.get("description") in x.get("bullets", []) else o.get("description", ""),
                        "highlights": x.get("bullets", [])})
        new["projects"] = out + [p for p in r["projects"] if p["url"] and p["name"].lower() not in seen]  # keep published links
    other = [k for s in r["skills"] for k in s["keywords"] if not canon(k)]
    new["skills"] = [{"name": "Skills", "level": "", "keywords": list(dict.fromkeys(list(t.get("skills", [])) + other))}]
    _trim(new)
    out = validate(new, r["meta"])
    out["meta"].update(job_id=job_id, removed=removed[:20])
    return out


def run_tailor(S: dict, job_id: str) -> None:
    e = step(S, "build_cv", "Tailoring your resume")
    job = jobsdb.get(job_id)
    r = get_resume(S)
    t, removed = cvmod.tailor({"cv": to_cv(r), "skills": S["profile"]["skills"]}, job, S["id"])
    S["v2"]["resume"] = merge_tailored(r, t, removed, job_id)
    e.update(state="done", summary=f"Tailored for {job['company']}" + (f"; removed {len(removed)} unproven line(s)" if removed else ""))


# ---------------------------------------------------------------- CV rating against real, cited benchmarks
# Every figure below is published and linked in the UI. "peer" = a distribution of real resumes, so "ahead of most"
# can be said honestly; the rest are benchmarks (no peer data), shown as met / not met. No invented percentiles.
SRC = {
    "cc": ("Cultivated Culture, 125,484 resume scans (2025, vendor)", "https://cultivatedculture.com/stats/", "industry data"),
    "tw": ("TalentWorks, 6,305 applications (vendor), via Cultivated Culture", "https://cultivatedculture.com/stats/", "industry data"),
    "rg_li": ("ResumeGo LinkedIn study (via Cultivated Culture)", "https://cultivatedculture.com/stats/", "survey"),
    "rg_pg": ("ResumeGo 2018, 482 recruiters (simulated)", "https://www.resumego.net/research/one-or-two-page-resumes/", "survey"),
    "cb": ("CareerBuilder / Harris Poll 2018, 1,100+ employers", "https://azbigmedia.com/business/workforce/employers-share-most-outrageous-resume-mistakes", "survey"),
    "js": ("Jobscan 2025: 97.8% of Fortune 500 use an ATS", "https://www.jobscan.co/blog/fortune-500-use-applicant-tracking-systems/", "industry data"),
    "ld": ("Ladders eye-tracking study 2018 (vendor)", "https://www.hrdive.com/news/eye-tracking-study-shows-recruiters-look-at-resumes-for-74-seconds/541582/", "industry data"),
    "nace": ("NACE Job Outlook 2025, 237 employers", "https://naceweb.org/talent-acquisition/candidate-selection/what-employers-seek-on-a-resume", "survey"),
    "mohe": ("MOHE Graduate Tracer Study 2024", "https://mohe.gov.my/en/download/statistics/2024-4/1708-bab-7-tracer-study-2024-pdf/file", "official"),
    "tc": ("TalentCorp 2025 survey, via Bernama", "https://bernama.com/en/news.php?id=2636806", "survey"),
}
NACE = {"Problem solving": (88.3, r"\b(solv\w*|fix\w*|debug\w*|troubleshoot\w*|improv\w*|reduc\w*|optimi[sz]\w*|automat\w*|resolv\w*)"),
        "Teamwork": (81.0, r"\b(team\w*|collaborat\w*|together|group|partner\w*|cross-functional|with \d+)"),
        "Written communication": (77.1, r"\b(wr[io]te|writ\w*|report\w*|document\w*|present\w*|blog\w*|article\w*|publish\w*|communicat\w*|taught)"),
        "Initiative": (73.7, r"\b(initiat\w*|founded|co-founded|started|launched|led|organi[sz]ed|volunteer\w*|proposed|self-taught)")}
MISSPELT = {"recieve": "receive", "seperate": "separate", "acheive": "achieve", "managment": "management", "enviroment": "environment",
            "developement": "development", "sucessful": "successful", "succesful": "successful", "experiance": "experience",
            "knowlege": "knowledge", "occured": "occurred", "untill": "until", "commited": "committed", "begining": "beginning",
            "definately": "definitely", "adress": "address", "comunication": "communication", "proffesional": "professional",
            "reccomend": "recommend", "teh": "the", "wich": "which", "becuase": "because", "accomodate": "accommodate",
            "responsibilites": "responsibilities", "programing": "programming", "databse": "database"}


def _bullets(r: dict) -> list[str]:
    out = [h for w in r["work"] for h in w["highlights"]] + [w["summary"] for w in r["work"] if w.get("summary")]
    out += [h for x in r["projects"] for h in x["highlights"]] + [x["description"] for x in r["projects"] if x.get("description")]
    return [b.strip() for b in out if b and b.strip()]


def _has_metric(b: str) -> bool:
    b = re.sub(r"\b(19|20)\d{2}\b", "", b)  # a year is not a result
    return bool(re.search(r"\d|%|\bRM\b|\$|\bUSD\b|\bSGD\b", b))


def typos(text: str) -> list[str]:
    """Cheap, high-precision flags only: repeated words, a lowercase 'i', space before punctuation, common misspellings."""
    out = [f"“{m.group(0)}” repeats a word" for m in re.finditer(r"\b(\w{2,})\s+\1\b", text, re.I) if not m.group(1).isdigit()]
    out += ["“i” should be “I”" for _ in re.finditer(r"(?<![\w'./-])i(?![\w'.@/-])", text)][:1]
    out += [f"space before “{m.group(1)}”" for m in re.finditer(r"\w\s+([,.;:!?])(?=\s|$)", text)][:2]
    out += [f"“{w}” → “{MISSPELT[w.lower()]}”" for w in re.findall(r"[A-Za-z]+", text) if w.lower() in MISSPELT]
    return list(dict.fromkeys(out))[:6]


def measure(r: dict, ats_text: str, pages: int, ats: int, job_skills: set[str], country: str = "") -> dict:
    """The rating itself: pure code over the CV, so it is testable and costs no AI call."""
    body = json.dumps({k: v for k, v in r.items() if k != "meta"}, ensure_ascii=False)
    walk = lambda x: [x] if isinstance(x, str) else [s for y in (x.values() if isinstance(x, dict) else x if isinstance(x, list) else []) for s in walk(y)]  # noqa: E731
    plain = " \n".join(t for t in walk({k: v for k, v in r.items() if k != "meta"}) if not re.match(r"https?://|\S+@\S+$", t))
    words = len(ats_text.split())
    bl = _bullets(r)
    nm = sum(map(_has_metric, bl))
    no_metric = [b for b in bl if not _has_metric(b)]
    li, gh = "linkedin.com" in body.lower(), "github.com" in body.lower()
    pf = bool(r["basics"].get("url")) and not re.search(r"linkedin|github", r["basics"]["url"], re.I)
    flags = typos(plain)
    nace = {k: bool(re.search(rx, plain, re.I)) for k, (_, rx) in NACE.items()}
    summ = len(r["basics"].get("summary", "").split())
    M = []

    def add(key, label, value, verdict, src, note, fix="", you=None, mark=None, mark_label="", band=None, peer=False):
        n, url, kind = SRC[src]
        M.append({"key": key, "label": label, "value": value, "verdict": verdict, "peer": peer, "note": note, "fix": fix,
                  "you": None if you is None else round(max(0.0, min(1.0, you)), 3), "mark": mark, "mark_label": mark_label,
                  "band": band, "source": {"name": n, "url": url, "kind": kind}})

    v = "ahead" if nm >= 5 else "behind" if nm == 0 else "typical"
    add("metrics", "Bullets with a number", f"{nm} of {len(bl)}", v, "cc",
        "26% of resumes have 5+ quantified bullets; 36% have none.",
        "" if v == "ahead" else f"Add a number to {5 - nm} more bullet{'s' if 5 - nm > 1 else ''} (users, %, hours saved, size)"
        + (f", e.g. “{no_metric[0][:60]}”" if no_metric else "") + ".", you=min(nm, 8) / 8, mark=5 / 8, mark_label="5+ (top 26%)", peer=True)
    v = "ahead" if 475 <= words <= 600 else "typical"
    add("words", "Length", f"{words} words", v, "tw",
        "Resumes of 475-600 words got about 2x the interviews; 77% of resumes fall outside that range (Cultivated Culture).",
        "" if v == "ahead" else (f"Add about {475 - words} words of real detail (results, tools, scope)." if words < 475
                                 else f"Cut about {words - 600} words: drop weak bullets and repeats."),
        you=words / 1000, band=[0.475, 0.6], mark_label="475-600 words", peer=True)
    add("linkedin", "LinkedIn link", "Yes" if li else "No", "ahead" if li else "typical", "rg_li",
        "48% of resumes include a LinkedIn link (Cultivated Culture). ResumeGo saw 13.5% callbacks when the link led to a complete profile, vs 7.9% with no link.",
        "" if li else "Add your LinkedIn profile URL under Basics (Website) or profiles.", you=1.0 if li else 0.0, mark=0.48,
        mark_label="48% include one", peer=True)
    add("pages", "Pages", f"{pages} page{'s' if pages != 1 else ''}", "met" if pages == 2 else "info" if pages == 1 else "below", "rg_pg",
        "No peer data. In a simulated study recruiters preferred two-page entry-level resumes 1.4x; one full page is fine for a student.",
        "Trim to two pages at most." if pages > 2 else "", you=min(pages, 3) / 3, mark=2 / 3, mark_label="2 pages preferred")
    add("ats", "Hiring-software read", f"{ats}/100", "met" if ats >= 85 else "below", "js",
        "No peer data. JIA parses your PDF the way an ATS does; 85 is JIA's own pass mark.",
        "" if ats >= 85 else "Fix the ATS notes under the preview (headings, contact details).", you=ats / 100, mark=0.85, mark_label="JIA pass mark 85")
    if job_skills:
        hit = scan(ats_text) & job_skills
        pct = round(100 * len(hit) / len(job_skills))
        miss = sorted(job_skills - hit)
        add("keywords", "Keywords from your jobs", f"{pct}% ({len(hit)} of {len(job_skills)})", "met" if pct >= 70 else "below", "js",
            "No peer data. Coverage of the skills your selected live listings ask for; 70% is JIA's own target.",
            "" if pct >= 70 else f"If you really have them, mention {', '.join(nice(m) for m in miss[:4])} in a bullet.", you=pct / 100, mark=0.7,
            mark_label="JIA target 70%")
    shown = [k for k, ok in nace.items() if ok]
    add("nace", "What employers look for", f"{len(shown)} of 4 shown", "met" if len(shown) >= 3 else "below", "nace",
        "Employers seek on resumes: problem solving 88.3%, teamwork 81.0%, written communication 77.1%, initiative 73.7%.",
        "" if len(shown) >= 3 else "Show " + " and ".join(k.lower() for k in NACE if k not in shown)[:120] + " with a real example.",
        you=len(shown) / 4, mark=0.75, mark_label="3 of 4")
    add("typos", "Typo flags", "None found" if not flags else f"{len(flags)} found", "met" if not flags else "below", "cb",
        "77% of hiring managers call typos an instant deal breaker. JIA checks only common slips, not full spelling.",
        "" if not flags else "Fix: " + "; ".join(flags[:3]) + ".")
    add("scan", "First-glance summary", f"{summ} words", "met" if 0 < summ <= 50 else "below", "ld",
        "Recruiters' first look lasted about 7.4 seconds: a short summary up top gets read.",
        "" if 0 < summ <= 50 else ("Add a 1-2 line summary: who you are and what you're after." if not summ else f"Cut the summary to 50 words (now {summ})."),
        you=min(summ, 100) / 100, band=[0.01, 0.5], mark_label="1-50 words")
    peer = [m for m in M if m["peer"]]
    a, b = sum(m["verdict"] == "ahead" for m in peer), sum(m["verdict"] == "behind" for m in peer)
    bench = [m for m in M if not m["peer"] and m["verdict"] != "info"]
    met = sum(m["verdict"] == "met" for m in bench)
    label = "Ahead of most" if a * 2 > len(peer) else "Behind most" if b * 2 > len(peer) else "Typical"
    ctx = [{"text": "97.8% of Fortune 500 companies use an applicant tracking system, so the parse check matters.", "source": "js"}]
    if country.lower() in ("", "malaysia", "my"):
        ctx += [{"text": "Malaysia: 92.5% of 2024 graduates were employed (87.2% from private universities).", "source": "mohe"},
                {"text": "72% of Malaysian employers say graduates are unprepared: proof beats claims.", "source": "tc"}]
    for c in ctx:
        n, url, kind = SRC[c.pop("source")]
        c["source"] = {"name": n, "url": url, "kind": kind}
    order = ["metrics", "typos", "keywords", "linkedin", "words", "ats", "nace", "scan", "pages"]
    fixes = [m["fix"] for m in sorted(M, key=lambda m: order.index(m["key"])) if m["fix"]][:4]
    return {"overall": {"label": label, "ahead": a, "behind": b, "of": len(peer), "met": met, "benchmarks": len(bench),
                        "text": f"ahead of most on {a} of {len(peer)} peer measures; meets {met} of {len(bench)} benchmarks"},
            "measures": M, "context": ctx, "fixes": fixes, "github": gh, "portfolio": pf}


def rating(S: dict) -> dict:
    """measure() on the CV as it renders now; cached by its content, so polling and re-opening cost nothing."""
    v, r = S["v2"], get_resume(S)
    keep = {k: x for k, x in r.items() if k != "meta"}
    m = r["meta"]
    key = hashlib.sha1(json.dumps([keep, [m.get(k) for k in ("template", "font", "size", "spacing", "sections", "photo")], v.get("selected")],
                                  sort_keys=True, default=str).encode()).hexdigest()
    hit = v.get("rating_cache")
    if hit and hit[0] == key:
        return hit[1]
    d = agent.OUT / S["id"]
    d.mkdir(parents=True, exist_ok=True)
    skills = set().union(*[(jobsdb.get(i) or {}).get("skills") or set() for i in v.get("selected", [])]) if v.get("selected") else set()
    with agent._files_lock:  # PyMuPDF is not thread-safe
        f = render(r, d / "_rating")
        x = cvmod.xray(d / f["pdf"])
        with pymupdf.open(d / f["pdf"]) as doc:
            text, pages = "\n".join(pg.get_text() for pg in doc), doc.page_count
    loc = (v.get("prefs") or {}).get("location") or {}
    out = measure(r, text, pages, x["ats_score"], skills, loc.get("country", "") if isinstance(loc, dict) else "")
    v["rating_cache"] = (key, out)
    return out


# ---------------------------------------------------------------- routes
class ResumeIn(BaseModel):
    id: str
    resume: dict


class Ref(BaseModel):
    id: str
    job_id: str = ""


@router.get("/api/v2/resume")
def resume_get(id: str, x_passcode: str | None = Header(None)):
    S = session(id, x_passcode)
    get_resume(S)
    return state(S)


@router.post("/api/v2/resume")
def resume_save(b: ResumeIn, x_passcode: str | None = Header(None)):
    S = session(b.id, x_passcode)
    old = get_resume(S)
    if len(json.dumps(b.resume)) > 200_000:
        raise HTTPException(400, "That resume is too large")
    try:
        S["v2"]["resume"] = validate(b.resume, old["meta"])
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    return state(S)


@router.post("/api/v2/resume/tailor")
def resume_tailor(b: Ref, x_passcode: str | None = Header(None)):
    S = session(b.id, x_passcode)
    if not jobsdb.get(b.job_id):
        raise HTTPException(404, "No such job")
    get_resume(S)
    background(S, run_tailor, b.job_id)
    return state(S)


@router.get("/api/v2/resume/preview", response_class=HTMLResponse)
def resume_preview(id: str, x_passcode: str | None = Header(None)):
    return HTMLResponse(preview_html(get_resume(session(id, x_passcode))))


def _no_errors(r: dict) -> None:
    n = sum(x["level"] == "error" for x in check(r))
    if n:
        raise HTTPException(409, f"Fix the {n} error{'s' if n > 1 else ''} listed beside the preview before exporting your CV.")


@router.post("/api/v2/resume/photo")
def resume_photo(id: str = Form(...), photo: UploadFile = File(...), x_passcode: str | None = Header(None)):
    """Optional photo: validated and re-encoded in code, kept with the session's other files."""
    S = session(id, x_passcode)
    r = get_resume(S)
    try:
        data = clean_photo(photo.file.read(PHOTO_MAX + 1))
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    d = agent.OUT / S["id"]
    d.mkdir(parents=True, exist_ok=True)
    name = f"photo-{hashlib.sha1(data).hexdigest()[:10]}.jpg"
    with agent._files_lock:
        (d / name).write_bytes(data)
        S["files"].add(name)
        _drop_photo(S, r, keep=name)
        r["meta"]["photo"] = f"{S['id']}/{name}"
    return state(S)


def _drop_photo(S: dict, r: dict, keep: str = "") -> None:
    old = (r["meta"].pop("photo", "") or "").split("/")[-1]
    if old and old != keep:
        (agent.OUT / S["id"] / old).unlink(missing_ok=True)
        S["files"].discard(old)


@router.post("/api/v2/resume/photo/remove")
def resume_photo_remove(b: Ref, x_passcode: str | None = Header(None)):
    S = session(b.id, x_passcode)
    with agent._files_lock:
        _drop_photo(S, get_resume(S))
    return state(S)


@router.post("/api/v2/resume/render")
def resume_render(b: Ref, x_passcode: str | None = Header(None)):
    S = session(b.id, x_passcode)
    r = get_resume(S)
    _no_errors(r)
    d = agent.OUT / S["id"]
    d.mkdir(parents=True, exist_ok=True)
    slug = re.sub(r"[^a-z0-9]+", "-", (r["basics"]["name"] or "resume").lower()).strip("-")[:30] or "resume"
    job = jobsdb.get(r["meta"]["job_id"]) if r["meta"].get("job_id") else None
    with agent._files_lock:  # PyMuPDF is not thread-safe
        files = render(r, d / f"Resume-{slug}-{r['meta']['template']}")
        x = cvmod.xray(d / files["pdf"], job["skills"] if job else None)
    S["files"].update(files.values())
    r["meta"].update(ats=x["ats_score"], ats_issues=x["issues"], keywords=x["keywords"], files=files)
    with _lock:
        rescore(S)  # the ATS score feeds every chance
    return {**state(S), **files, "ats": x["ats_score"], "xray": x}


@router.get("/api/v2/resume/thumb")
def resume_thumb(id: str, template: str, x_passcode: str | None = Header(None)):
    """Page one of the student's own CV in a design (with that design's font and colour), as a small PNG for the
    picker. Rendered in code, cached per design until the CV changes."""
    S = session(id, x_passcode)
    if template not in TEMPLATES:
        raise HTTPException(400, f"template must be one of {', '.join(TEMPLATES)}")
    r = get_resume(S)
    font, accent = PRESETS[template]
    rr = {**r, "meta": {**r["meta"], "template": template, "font": font, "accent": accent}}
    key = hashlib.sha1(json.dumps({k: v for k, v in rr.items() if k != "meta"} | {"m": [rr["meta"].get(k) for k in ("template", "size", "spacing", "sections", "photo")]},
                                  sort_keys=True, default=str).encode()).hexdigest()
    cache = S["v2"].setdefault("thumbs", {})
    if cache.get(template, ("",))[0] != key:
        with agent._files_lock, pymupdf.open(stream=pdf_bytes(rr), filetype="pdf") as doc:  # PyMuPDF is not thread-safe
            cache[template] = (key, doc[0].get_pixmap(dpi=48).tobytes("png"))
    return Response(cache[template][1], media_type="image/png", headers={"Cache-Control": "no-store"})


@router.get("/api/v2/resume/json")
def resume_json(id: str, x_passcode: str | None = Header(None)):
    full = get_resume(session(id, x_passcode))
    _no_errors(full)
    r = {k: v for k, v in full.items() if k != "meta"}
    r["$schema"] = "https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json"
    return Response(json.dumps(r, ensure_ascii=False, indent=2), media_type="application/json",
                    headers={"Content-Disposition": 'attachment; filename="resume.json"'})


@router.get("/api/v2/resume/rating")
def resume_rating(id: str, x_passcode: str | None = Header(None)):
    return {"rating": rating(session(id, x_passcode))}


# ---------------------------------------------------------------- ATS X-ray: the original upload vs JIA's CV, parsed alike
_XRAY: dict[str, dict] = {}  # content hash -> xray_detail; shared by sessions (the sample CV is the same file for everyone)


def _xray_cached(key: str, make) -> dict:
    if key not in _XRAY:
        if len(_XRAY) >= 64:  # ponytail: drop the oldest entry; an LRU only matters with many concurrent students
            _XRAY.pop(next(iter(_XRAY)))
        _XRAY[key] = make()
    return _XRAY[key]


def xray_compare(S: dict, job_id: str = "") -> dict:
    """Both sides computed in code (no AI): the student's original file and the PDF JIA makes now, each parsed by
    cv.xray_detail with the same job's keywords. Cached per content hash, so re-opening the panel costs nothing."""
    v, r = S["v2"], get_resume(S)
    jid = job_id or r["meta"].get("job_id") or next(iter(v.get("selected") or []), "")
    job = jobsdb.get(jid) if jid else None
    skills = set(job["skills"]) if job else set()
    sk = ",".join(sorted(skills))
    o = S.get("original_xray") or {}
    path = Path(o["path"]) if o.get("path") else None
    before, reason = None, ""
    if path and path.is_file():
        key = "o:" + hashlib.sha1(path.read_bytes() + sk.encode()).hexdigest()
        with agent._files_lock:  # PyMuPDF is not thread-safe
            before = _xray_cached(key, lambda: cvmod.xray_detail(path, skills))
    elif path:
        reason = "Your original file is no longer on the server (uploads are cleared when JIA restarts), so only JIA's CV is shown."
    elif any(e.get("typed") for e in (S["profile"].get("cv") or {}).get("experience", [])):
        reason = "You typed your experience instead of uploading a CV, so there's no original file to read. Here's how a hiring system reads the CV JIA built from your answers."
    else:
        reason = "You didn't upload a CV, so there's no original file to read. Here's how a hiring system reads the CV JIA built for you."
    keep = {k: x for k, x in r.items() if k != "meta"}
    m = r["meta"]
    key = "p:" + hashlib.sha1(json.dumps([keep, [m.get(k) for k in ("template", "font", "size", "spacing", "sections", "photo")], sk],
                                         sort_keys=True, default=str).encode()).hexdigest()

    def jia_side() -> dict:
        d = agent.OUT / S["id"]
        d.mkdir(parents=True, exist_ok=True)
        f = render(r, d / "_xray")
        return {**cvmod.xray_detail(d / f["pdf"], skills), "file": f"JIA's CV ({m['template'].title()} design)"}

    with agent._files_lock:
        after = _xray_cached(key, jia_side)
    return {"job": {"id": job["id"], "title": job["title"], "company": job["company"]} if job else None,
            "before": before, "before_reason": reason, "after": after,
            "delta": after["score"] - before["score"] if before else None}


@router.get("/api/v2/resume/xray")
def resume_xray(id: str, job_id: str = "", x_passcode: str | None = Header(None)):
    return xray_compare(session(id, x_passcode), job_id[:1024])  # live listing ids run to ~700 chars
