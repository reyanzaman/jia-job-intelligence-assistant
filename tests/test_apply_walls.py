"""Run: .venv\\Scripts\\python -m tests.test_apply_walls   (local HTML fixtures only: no network, no AI, never touches a real CAPTCHA)
Auto-fill must spot a "verify you are human" page fast, step aside, try the next link, and keep the last frame."""
import tempfile
import threading
from pathlib import Path

from unlockd import agent
from unlockd import apply as ap

BOT = """<html><head><title>Just a moment...</title></head><body><h1>www.example-board.com</h1>
<p>Performing security verification</p><p>This website uses a security service to protect against malicious bots.
This page is displayed while the website verifies you are not a bot.</p><div class=spinner></div></body></html>"""
LOGIN = """<html><head><title>Sign in</title></head><body><h1>Sign in to apply</h1>
<input type=email name=email><input type=password name=pw><button>Sign in</button></body></html>"""
FORM = """<html><head><title>Apply</title></head><body><h1>Apply</h1><form onsubmit="document.title='SUBMITTED';return false">
<label for=fn>First name</label><input id=fn><label for=e>Email</label><input id=e type=email>
<button type=submit>Submit application</button></form></body></html>"""

ap.WALL_S = 5  # the real limit is 15 s; the fixtures settle at once

try:
    from playwright.sync_api import sync_playwright  # noqa: F401
except ImportError:
    sync_playwright = None
    print("playwright not installed: skipped the auto-fill wall checks")


def run(urls: list[str]) -> dict:
    S = {"id": "walls", "files": set(), "v2": {"applications": {"j": {"log": [], "screens": [], "status": "filling"}}}}
    f = ap.Filler(S, "j", urls, {"first": "Aina", "email": "aina@example.com"})
    f.q.put(("close", threading.Event()))  # if JIA reaches "awaiting approval", let it close straight away
    f.run()  # same thread is fine: the test only needs the result
    return S


if sync_playwright:
    with tempfile.TemporaryDirectory() as d:
        agent.OUT = Path(d) / "out"
        pages = {}
        for name, html in (("bot", BOT), ("login", LOGIN), ("form", FORM)):
            pages[name] = Path(d) / f"{name}.html"
            pages[name].write_text(html, encoding="utf-8")
        uri = {k: v.as_uri() for k, v in pages.items()}

        # 1. only a bot wall: JIA stops honestly, says so, and the last frame stays visible
        S = run([uri["bot"]])
        app = S["v2"]["applications"]["j"]
        assert app["status"] == "manual" and app["stop"] == "bot", app
        assert "verify you are human" in app["error"] and "apply with your pack" in app["error"], app["error"]
        assert app["screens"] and (agent.OUT / "walls" / app["screens"][-1]).exists()
        assert len(app["screens"]) <= ap.KEEP_SHOTS and app["phase"] == ""

        # 2. bot wall first, then the employer's form: JIA moves on and stops before submit
        S = run([uri["bot"], uri["form"]])
        app = S["v2"]["applications"]["j"]
        assert app["tried"][0]["result"] == "bot", app
        assert app["status"] == "awaiting_approval" and app["apply_url"] == uri["form"], app["log"]
        assert any("Trying the next link" in l for l in app["log"])

        # 3. a CAPTCHA widget inside a real form is not a wall: JIA fills, then hands the CAPTCHA to the student
        pages["form"].write_text(FORM.replace("<button", "<div class=cf-turnstile></div><button"), encoding="utf-8")
        S = run([uri["form"]])
        app = S["v2"]["applications"]["j"]
        assert app["status"] == "manual" and app["stop"] == "captcha" and "Filled 2 field(s)" in app["log"], app["log"]
        assert sum("CAPTCHA" in l for l in app["log"]) == 1, app["log"]

        # 4. a sign-in wall is named as one
        S = run([uri["login"]])
        app = S["v2"]["applications"]["j"]
        assert app["status"] == "manual" and app["stop"] == "login", app

# best link first: the employer's ATS over an aggregator; old rows fall back to the one listing link
links = '[{"url": "https://www.jobleads.com/x"}, {"url": "https://acme.wd3.myworkdayjobs.com/job/1", "direct": true}]'
assert ap.targets({"url": "https://www.jobleads.com/x"}, {"apply_links": links})[0].startswith("https://acme.wd3")
assert ap.targets({"url": "https://www.jobleads.com/x"}, {"apply_links": None}) == ["https://www.jobleads.com/x"]
print("apply wall checks passed")
