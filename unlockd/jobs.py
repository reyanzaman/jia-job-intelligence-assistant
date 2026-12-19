"""Job listings: fetch from public sources, store in SQLite, extract skills once at insert time.

CLI:  python -m unlockd.jobs jsearch "software engineer intern"     (needs RAPIDAPI_KEY)
      python -m unlockd.jobs greenhouse xendit                         (public company board)
      python -m unlockd.jobs stats
"""
import hashlib
import html
import ipaddress
import json
import socket
import os
import re
import sqlite3
import sys
import time
from pathlib import Path

import httpx

from .skills import scam_flags, scan

DB = Path(os.getenv("UNLOCKD_DB", Path(__file__).resolve().parent.parent / "data" / "unlockd.db"))
UA = {"User-Agent": "Unlockd-student-project/0.1 (competition prototype)"}


def db() -> sqlite3.Connection:
    DB.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.execute("""create table if not exists jobs(
        id text primary key, title text, company text, location text, remote int, description text,
        url text, apply_email text, source text, posted text, salary text, skills text, flags text, fetched_at real,
        lat real, lon real, logo text)""")
    if "country" not in {r[1] for r in con.execute("pragma table_info(jobs)")}:
        con.execute("alter table jobs add column country text")
    if "apply_links" not in {r[1] for r in con.execute("pragma table_info(jobs)")}:
        con.execute("alter table jobs add column apply_links text")  # JSON [{publisher, url, direct}]; older rows: null
    con.execute("create table if not exists spend(ts real, session text, usd real)")
    con.execute("create table if not exists geocache(q text primary key, lat real, lon real, label text, country text)")
    return con


def strip_html(s: str) -> str:
    s = re.sub(r"<(br|/p|/li|/h\d)[^>]*>", "\n", s or "", flags=re.I)
    s = re.sub(r"<li[^>]*>", "\n- ", s, flags=re.I)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", s)).strip()


def save(rows: list[dict]) -> int:
    con = db()
    for r in rows:
        text = f"{r['title']}\n{r['description']}"
        email = re.search(r"[\w.+-]+@[\w-]+\.[\w.]+", r["description"] or "")
        con.execute("insert or replace into jobs values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (
            r["id"], r["title"], r["company"], r["location"], int(r.get("remote", False)), r["description"][:12000],
            r["url"], email.group(0) if email else None, r["source"], r.get("posted", ""), r.get("salary", ""),
            json.dumps(sorted(scan(text))), json.dumps(scam_flags(text)), time.time(),
            r.get("lat"), r.get("lon"), r.get("logo"), r.get("country") or "", json.dumps(r.get("apply_links") or [])))
    con.commit()
    return len(rows)


def fetch_indeed(query: str, country: str = "my") -> list[dict]:
    """Indeed via OpenWebNinja's Real-Time Indeed Data API: same key and job format as JSearch, but the account
    must also subscribe to that API (free tier) at https://app.openwebninja.com/api/realtime-indeed-data."""
    return fetch_jsearch(query, 1, country, url="https://api.openwebninja.com/realtime-indeed-data/search", via="Indeed")


def fetch_jsearch(query: str, pages: int = 2, country: str = "my", url: str = "", via: str = "Google Jobs via JSearch") -> list[dict]:
    """Google Jobs via JSearch (OpenWebNinja key 'ak_…', or a RapidAPI key). Free tiers cover a few hundred listings."""
    # the main key, then the backup (JSEARCH_KEY_BACKUP) when the main one is out of quota or refused
    keys = [k for k in (os.getenv("JSEARCH_KEY") or os.getenv("RAPIDAPI_KEY"), os.getenv("JSEARCH_KEY_BACKUP")) if k]
    if not keys:
        raise RuntimeError("no JSEARCH_KEY set")
    for n, key in enumerate(keys):
        rapid = not key.startswith("ak_")
        if url and rapid:
            raise RuntimeError(f"{via} needs an OpenWebNinja key (ak_…)")
        u = url or ("https://jsearch.p.rapidapi.com/search" if rapid else "https://api.openwebninja.com/jsearch/search")
        headers = {"x-rapidapi-key": key, "x-rapidapi-host": "jsearch.p.rapidapi.com"} if rapid else {"x-api-key": key}
        r = httpx.get(u, timeout=60, headers=headers,
                      params={"query": query, "country": country, "page": 1, "num_pages": pages, "date_posted": "month"})
        if r.status_code in (401, 403, 429) and n + 1 < len(keys):
            print(f"[jobs] job-search key {n + 1} answered {r.status_code}; trying the backup key", flush=True)
            continue
        r.raise_for_status()
        break
    out = []
    for j in r.json().get("data", []):
        lo, hi = j.get("job_min_salary"), j.get("job_max_salary")
        # the description is often cut short; the highlights and required skills hold the real requirements
        extra = [f"{k}:\n- " + "\n- ".join(v) for k, v in (j.get("job_highlights") or {}).items() if v]
        if j.get("job_required_skills"):
            extra.append("Required skills: " + ", ".join(j["job_required_skills"]))
        out.append({"id": "js-" + j["job_id"], "title": j.get("job_title", ""), "company": j.get("employer_name", ""),
                    "location": ", ".join(x for x in [j.get("job_city"), j.get("job_state")] if x) or "Malaysia",
                    "remote": bool(j.get("job_is_remote")),
                    "description": "\n\n".join([j.get("job_description", "")] + extra),
                    "url": j.get("job_apply_link") or j.get("job_google_link", ""), "source": via if via == "Indeed" else f"{via} ({j.get('job_publisher') or '?'})", "posted": j.get("job_posted_at_datetime_utc", ""),
                    "salary": j.get("job_salary_string") or (f"{lo}-{hi}/{j.get('job_salary_period', '')}" if lo else ""),
                    "lat": j.get("job_latitude"), "lon": j.get("job_longitude"), "logo": j.get("employer_logo"),
                    "country": COUNTRY_NAME.get((j.get("job_country") or country).lower(), j.get("job_country") or ""),
                    # every place to apply (employer site, ATS, boards): auto-fill tries direct ones before aggregators
                    "apply_links": [{"publisher": o.get("publisher") or "", "url": o["apply_link"], "direct": bool(o.get("is_direct"))}
                                    for o in j.get("apply_options") or [] if o.get("apply_link")]
                    or ([{"publisher": j.get("job_publisher") or "", "url": j["job_apply_link"], "direct": bool(j.get("job_apply_is_direct"))}]
                        if j.get("job_apply_link") else [])})
    return out


SEED_QUERIES = ["software engineer intern", "web developer intern", "data analyst intern", "AI machine learning intern",
                "UI UX design intern", "digital marketing intern", "finance accounting intern", "business analyst intern",
                "cybersecurity intern", "mobile app developer intern"]


ROLE_QUERY = {"Software / Backend": "software engineer intern", "Data analyst": "data analyst intern",
              "AI / Machine learning": "AI machine learning intern", "Product": "product management intern",
              "UX / UI design": "UI UX design intern", "Marketing": "digital marketing intern",
              "Finance / Accounting": "finance accounting intern"}
LIVE_TTL = float(os.getenv("LIVE_REFRESH_HOURS", "6")) * 3600  # ponytail: one fetch per role per 6 h keeps the free JSearch quota alive


def refresh(role: str) -> dict:
    """Pull today's listings for this role from Google Jobs into the store, at most once per LIVE_TTL.
    Raises on network/quota errors; the caller falls back to the stored listings."""
    q = (ROLE_QUERY.get(role) or f"{role} intern") + " Malaysia"
    con = db()
    con.execute("create table if not exists refreshed(query text primary key, at real, n int)")
    row = con.execute("select at from refreshed where query=?", (q,)).fetchone()
    if row and time.time() - row["at"] < LIVE_TTL:
        return {"at": row["at"], "new": 0, "cached": True}
    if not (os.getenv("JSEARCH_KEY") or os.getenv("RAPIDAPI_KEY") or os.getenv("JSEARCH_KEY_BACKUP")):
        raise RuntimeError("no JSEARCH_KEY set")
    rows = fetch_jsearch(q, pages=1)
    known = {r[0] for r in con.execute("select id from jobs")}
    save(rows)
    con.execute("insert or replace into refreshed values(?,?,?)", (q, time.time(), len(rows)))
    con.commit()
    return {"at": time.time(), "new": sum(r["id"] not in known for r in rows), "fetched": len(rows), "cached": False}


COUNTRY_CODE = {"malaysia": "my", "singapore": "sg", "united states": "us", "usa": "us", "united kingdom": "gb",
                "uk": "gb", "australia": "au", "india": "in", "indonesia": "id", "canada": "ca", "germany": "de",
                "netherlands": "nl", "ireland": "ie", "new zealand": "nz", "japan": "jp", "hong kong": "hk",
                "united arab emirates": "ae", "uae": "ae", "philippines": "ph", "thailand": "th", "vietnam": "vn",
                "china": "cn", "france": "fr", "spain": "es", "south africa": "za", "pakistan": "pk", "bangladesh": "bd"}
COUNTRY_NAME = {v: k.title() for k, v in COUNTRY_CODE.items() if len(k) > 3} | {"us": "United States", "gb": "United Kingdom", "ae": "United Arab Emirates"}


def fetch_remotive(query: str) -> list[dict]:
    """Remote jobs worldwide (public API, no key)."""
    r = httpx.get("https://remotive.com/api/remote-jobs", params={"search": query, "limit": 40}, headers=UA, timeout=40)
    r.raise_for_status()
    return [{"id": f"rm-{j['id']}", "title": j["title"], "company": j["company_name"], "location": j.get("candidate_required_location") or "Remote",
             "remote": True, "description": strip_html(j.get("description", "")), "url": j["url"], "source": "Remotive",
             "posted": j.get("publication_date", ""), "salary": j.get("salary", ""), "logo": j.get("company_logo"), "country": "Remote"}
            for j in r.json().get("jobs", [])]


def fetch_arbeitnow(query: str) -> list[dict]:
    """Europe and remote jobs (public API, no key). The API has no search, so titles are filtered here."""
    r = httpx.get("https://www.arbeitnow.com/api/job-board-api", headers=UA, timeout=40)
    r.raise_for_status()
    words = [w for w in query.lower().split() if len(w) > 2 and w not in {"intern", "internship"}]
    out = []
    for j in r.json().get("data", []):
        if words and not any(w in j["title"].lower() for w in words):
            continue
        out.append({"id": f"an-{j['slug'][:60]}", "title": j["title"], "company": j["company_name"], "location": j.get("location", ""),
                    "remote": bool(j.get("remote")), "description": strip_html(j.get("description", "")), "url": j["url"],
                    "source": "Arbeitnow", "posted": time.strftime("%Y-%m-%d", time.gmtime(j.get("created_at") or time.time())),
                    "country": "Germany" if not j.get("remote") else "Remote"})
    return out


def fetch_adzuna(query: str, country: str = "sg") -> list[dict]:
    """Adzuna (19 countries; needs free ADZUNA_APP_ID / ADZUNA_APP_KEY)."""
    aid, akey = os.getenv("ADZUNA_APP_ID"), os.getenv("ADZUNA_APP_KEY")
    if not (aid and akey):
        return []
    r = httpx.get(f"https://api.adzuna.com/v1/api/jobs/{country}/search/1", headers=UA, timeout=40,
                  params={"app_id": aid, "app_key": akey, "what": query, "results_per_page": 30, "max_days_old": 45})
    r.raise_for_status()
    return [{"id": f"az-{j['id']}", "title": j["title"], "company": (j.get("company") or {}).get("display_name", ""),
             "location": (j.get("location") or {}).get("display_name", ""), "remote": False, "description": j.get("description", ""),
             "url": j.get("redirect_url", ""), "source": "Adzuna", "posted": j.get("created", ""), "lat": j.get("latitude"),
             "lon": j.get("longitude"), "country": COUNTRY_NAME.get(country, country.upper()),
             "salary": f"{j['salary_min']:.0f}-{j.get('salary_max', 0):.0f}" if j.get("salary_min") else ""} for j in r.json().get("results", [])]


def geocode(q: str) -> dict | None:
    """Place name -> {lat, lon, label, country} via OpenStreetMap Nominatim, cached forever."""
    q = (q or "").strip()
    if not q:
        return None
    con = db()
    row = con.execute("select * from geocache where q=?", (q.lower(),)).fetchone()
    if row:
        return dict(row) if row["lat"] is not None else None
    try:
        r = httpx.get("https://nominatim.openstreetmap.org/search", headers=UA, timeout=20,
                      params={"q": q, "format": "json", "limit": 1, "addressdetails": 1, "accept-language": "en"})
        hit = (r.json() or [None])[0]
    except Exception:
        return None  # offline: the caller falls back to the built-in Malaysian places
    out = {"q": q.lower(), "lat": float(hit["lat"]), "lon": float(hit["lon"]), "label": hit["display_name"][:120],
           "country": (hit.get("address") or {}).get("country", "")} if hit else {"q": q.lower(), "lat": None, "lon": None, "label": "", "country": ""}
    con.execute("insert or replace into geocache values(:q,:lat,:lon,:label,:country)", out)
    con.commit()
    return out if hit else None


def fetch_greenhouse(board: str) -> list[dict]:
    """Public Greenhouse job board, Malaysia-based roles only."""
    r = httpx.get(f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs", params={"content": "true"}, headers=UA, timeout=40)
    r.raise_for_status()
    out = []
    for j in r.json().get("jobs", []):
        loc = (j.get("location") or {}).get("name", "")
        if not re.search(r"malaysia|kuala|selangor|penang|johor|\bMY\b", loc, re.I):
            continue
        out.append({"id": f"gh-{board}-{j['id']}", "title": j["title"], "company": board.title(), "location": loc,
                    "remote": "remote" in loc.lower(), "description": strip_html(html.unescape(j.get("content", ""))),
                    "url": j.get("absolute_url", ""), "source": f"{board.title()} careers (Greenhouse)", "posted": j.get("updated_at", "")})
    return out


def fetch_url(url: str) -> dict:
    """A single listing the student pasted. Page text is untrusted data."""
    if not re.match(r"https?://", url):
        raise ValueError("Please paste a full link starting with http:// or https://")
    for _ in range(4):  # follow redirects by hand so every hop is checked
        for info in socket.getaddrinfo(httpx.URL(url).host, None):  # never fetch internal/private addresses
            if not ipaddress.ip_address(info[4][0]).is_global:
                raise ValueError("That link points to a private address.")
        r = httpx.get(url, headers=UA, timeout=30, follow_redirects=False)
        if not r.is_redirect:
            break
        url = str(r.url.join(r.headers["location"]))
    r.raise_for_status()
    page = r.text
    title = re.search(r"<title[^>]*>(.*?)</title>", page, re.I | re.S)
    body = strip_html(re.sub(r"<(script|style|nav|footer)[^>]*>.*?</\1>", " ", page, flags=re.I | re.S))
    return {"id": "url-" + hashlib.sha1(url.encode()).hexdigest()[:12], "title": strip_html(title.group(1))[:120] if title else url,
            "company": re.sub(r"^www\.", "", httpx.URL(url).host), "location": "", "description": body[:12000],
            "url": url, "source": "Pasted by student"}


SEEN_HOURS = float(os.getenv("LIVE_SEEN_HOURS", "24"))


def all_jobs(seen_hours: float | None = SEEN_HOURS) -> list[dict]:
    """Stored listings that a live search returned in the last `seen_hours` (None: any time), posted in the last
    30 days, with the same job posted on several boards kept once (the most detailed copy). A listing that stops
    appearing in live results has usually closed, so it drops off the board within a day."""
    rows = db().execute("select * from jobs order by length(skills) desc, length(description) desc").fetchall()
    old = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 30 * 86400))  # the live searches ask for the last month
    since = time.time() - seen_hours * 3600 if seen_hours else 0
    seen, out = set(), []
    for r in rows:
        if (r["posted"] and r["posted"][:10] < old) or (r["fetched_at"] or 0) < since:
            continue
        key = (r["title"].lower().strip(), r["company"].lower().strip())
        if key not in seen:
            seen.add(key)
            out.append(dict(r, skills=set(json.loads(r["skills"])), flags=json.loads(r["flags"]), country=r["country"] or ("Malaysia" if r["id"].startswith(("js-", "gh-")) else "")))
    return out


# Sites that copy listings from elsewhere. Their pages redirect to an unrelated search page once the original is gone
# (seen live: a Petronas internship on Expertini opened a page of other companies' jobs), so JIA never presents one
# of their links as "the listing".
REPOSTER = re.compile(r"expertini|trabajo|jobleads|jooble|bebee|talent\.com|recruit\.net|whatjobs|careerjet|jora|jobrapido|"
                      r"jobsora|neuvoo|learn4good|grabjobs|hiringcafe|jobilize|jobted|ziprecruiter|simplyhired", re.I)


def _host(url: str) -> str:
    return re.sub(r"^www\.", "", httpx.URL(url).host) if re.match(r"https?://", url or "") else ""


def listing(j: dict) -> dict:
    """The link to show for a job: the employer's own page or a real job board, direct links first. When only re-posting
    sites carry it (Google Jobs itself knows no other copy: checked with JSearch's job-details and a fresh search), the
    re-poster's page, which is where its Apply button is; `reposted` lets the page warn that such copies can go stale."""
    raw = j.get("apply_links") or "[]"
    opts = (json.loads(raw) if isinstance(raw, str) else raw) + [{"url": j.get("url") or ""}]
    urls = [o["url"] for o in sorted(opts, key=lambda o: not o.get("direct")) if re.match(r"https?://", o.get("url") or "")]
    own = [u for u in urls if not REPOSTER.search(_host(u))]
    url = (own or urls or [""])[0]
    return {"url": url, "reposted": bool(url) and not own, "listed_on": _host(url)}


def get(job_id: str) -> dict | None:
    r = db().execute("select * from jobs where id=?", (job_id,)).fetchone()
    return dict(r, skills=set(json.loads(r["skills"])), flags=json.loads(r["flags"])) if r else None


if __name__ == "__main__":
    from dotenv import load_dotenv
    load_dotenv()
    cmd, *args = sys.argv[1:] or ["stats"]
    if cmd == "jsearch":
        print("saved", save(fetch_jsearch(" ".join(args) + " Malaysia")))
    elif cmd == "seed":  # the demo snapshot: the internship types students search for most
        for q in SEED_QUERIES:
            try:
                print(f"{q}: saved", save(fetch_jsearch(q + " Malaysia", pages=2)))
            except Exception as e:
                print(f"{q}: failed ({e})")
    elif cmd == "greenhouse":
        print("saved", save(fetch_greenhouse(args[0])))
    elif cmd == "url":
        print("saved", save([fetch_url(args[0])]))
    con = db()
    print(con.execute("select count(*) from jobs").fetchone()[0], "jobs in", DB)
    for r in con.execute("select source, count(*) n from jobs group by source order by n desc"):
        print(f"  {r['n']:4}  {r['source']}")
