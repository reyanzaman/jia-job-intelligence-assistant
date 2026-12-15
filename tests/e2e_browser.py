"""End-to-end browser tests for JIA (fictional students only).

Needs the server running on :8000, and Playwright (dev only, not in requirements.txt):
    pip install playwright          # drives the installed Microsoft Edge, no browser download
    python tests/e2e_browser.py [s1|s2|s3|s4|s5|s6|all]
Each run makes about 3 missions of real AI calls (about 10 US cents) and writes screenshots to tests/e2e_out.
"""
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:8000"
APP = Path(__file__).resolve().parent.parent
SHOTS = Path(__file__).resolve().parent / "e2e_out"
SHOTS.mkdir(exist_ok=True)
results, errors = [], []


def check(name, ok, detail=""):
    results.append({"check": name, "ok": bool(ok), "detail": str(detail)[:300]})
    print(("PASS " if ok else "FAIL ") + name + (f"  [{detail}]" if detail else ""), flush=True)


def wait_idle(page, timeout=180):
    page.wait_for_timeout(600)
    page.wait_for_function("() => !busy", timeout=timeout * 1000)
    page.wait_for_timeout(700)


def wait_followup(page, timeout=240):
    """JIA keeps working after the mission (project plan + interview cheat sheet): wait until that lands."""
    page.wait_for_function("() => !busy && !(document.querySelector('.jianote span')?.textContent || '').includes('preparing')",
                           timeout=timeout * 1000)
    page.wait_for_timeout(700)


def new_page(browser, w=1440, h=900, mobile=False):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=mobile, has_touch=mobile)
    page = ctx.new_page()
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.wait_for_function("() => SID")
    page.evaluate("document.querySelector('#speak').checked = false")  # keep the voice quota for the demo
    return page


def ask(page, text):
    before = page.locator("#feed > *").count()
    page.fill("#text", text)
    page.press("#text", "Enter")
    wait_idle(page)
    return page.locator("#feed > .row.agent .bubble").last.inner_text(), page.locator("#feed > *").count() - before


def s1(browser):
    """Sample student (phone photo) through the whole placement journey."""
    page = new_page(browser)
    page.screenshot(path=SHOTS / "brief.png")
    page.click("#demoBtn")
    page.wait_for_selector("#checkPanel:not([hidden])", timeout=90000)
    n = page.locator("#found .sk").count()
    check("s1 skills found from photo CV", n >= 5, n)
    page.locator("#found .sk button").first.click()
    check("s1 skill can be removed", page.locator("#found .sk.off").count() == 1)
    page.locator("#found .sk button").first.click()
    check("s1 skill can be restored", page.locator("#found .sk.off").count() == 0)
    page.wait_for_timeout(400)
    page.screenshot(path=SHOTS / "check.png")
    t0 = time.time()
    page.click("#runBtn")
    page.wait_for_selector(".hero", timeout=240000)
    wait_idle(page)
    check("s1 mission time under 60 s", time.time() - t0 < 60, f"{time.time() - t0:.1f}s")
    tiles = page.locator(".tile").count()
    check("s1 plan shows 4 tiles", tiles == 4, tiles)
    summary = page.locator(".hero .top p").inner_text()
    check("s1 summary greets by first name", "Aina" in summary, summary)
    check("s1 job matches listed", page.locator(".c-jobs .jr").count() >= 3)
    src = page.locator(".c-jobs .jsrc").inner_text()
    check("s1 listings say where they came from and how fresh", "Google Jobs" in src, src)
    check("s1 live Google Jobs step ran", page.evaluate("() => [...document.querySelectorAll('li .l')].some(e => /Google Jobs/.test(e.textContent))") or "Live" in src)
    check("s1 unlock card shown", page.locator(".c-unlock").count() == 1)
    packs = page.locator(".c-pack").count()
    check("s1 three applications prepared", packs == 3, packs)
    cos = page.locator(".c-pack .pkh .jm b").all_inner_texts()
    check("s1 each application is a different company", len(set(cos)) == len(cos) == 3, cos)
    check("s1 placement plan has 5 steps", page.locator(".c-journey li[data-k]").count() == 5)
    check("s1 CV step done automatically", page.locator(".c-journey li[data-k=cv].done").count() == 1)
    wait_followup(page)
    check("s1 JIA planned the project unasked", page.locator(".gen[data-tag=project] .gsteps li").count() >= 3)
    check("s1 JIA made an interview cheat sheet unasked", page.locator(".gen[data-tag=cheatsheet]").count() == 1,
          page.locator(".gen[data-tag=cheatsheet]").first.inner_text()[:160] if page.locator(".gen[data-tag=cheatsheet]").count() else "")
    check("s1 JIA says what it prepared", "went ahead" in page.locator(".jianote").inner_text(), page.locator(".jianote").inner_text())
    check("s1 plan points to the ready project plan", page.locator(".c-journey li[data-k=project] .btn").inner_text() == "See the plan")
    page.evaluate("scrollTo(0,0)")
    page.wait_for_timeout(1500)
    page.screenshot(path=SHOTS / "plan.png")
    page.locator(".c-journey").scroll_into_view_if_needed()
    page.evaluate("scrollBy(0,-100)")
    page.wait_for_timeout(500)
    page.screenshot(path=SHOTS / "journey.png")
    page.locator(".c-unlock").scroll_into_view_if_needed()
    page.evaluate("scrollBy(0,-100)")
    page.wait_for_timeout(1800)
    page.screenshot(path=SHOTS / "unlock.png")
    # downloads work
    href = page.locator(".c-pack a[href^='/files/']").first.get_attribute("href")
    r = page.request.get(URL + href)
    check("s1 tailored CV downloads", r.status == 200 and len(r.body()) > 1000, f"{r.status} {len(r.body())}B")
    # the student marks all applications as sent
    for b in page.locator(".c-pack [data-a=done]").all():
        b.click()
        b.wait_for(state="attached"); page.wait_for_function("b => b.disabled", arg=b.element_handle(), timeout=15000)
    check("s1 'send applications' step ticks off", page.locator(".c-journey li[data-k=apps].done").count() == 1)
    cheer = page.locator("#feed > .row.agent .bubble").last.inner_text()
    check("s1 JIA cheers and suggests what's next", "all 3 sent" in cheer and "this week" in cheer, cheer)
    page.locator(".c-pack").first.scroll_into_view_if_needed()
    page.evaluate("scrollBy(0,-100)")
    page.wait_for_timeout(400)
    page.screenshot(path=SHOTS / "packs.png")
    page.locator(".gen[data-tag=project]").screenshot(path=SHOTS / "project.png")
    page.locator(".gen[data-tag=cheatsheet]").screenshot(path=SHOTS / "cheatsheet.png")
    # mock interview
    page.click(".c-journey li[data-k=interview] .btn")
    wait_idle(page)
    q = page.locator(".gen .gq").last
    check("s1 interview asks a question", q.count() == 1, q.inner_text()[:150] if q.count() else "")
    bub = page.locator("#feed .row.user .bubble").all_inner_texts()
    check("s1 no internal job ids shown to the student", not any("(job " in t for t in bub), [t for t in bub if "(job " in t][:1])
    q.locator("textarea").fill("In my campus shuttle tracker project I combined GPS logs with the bus timetable in Python, "
                               "cleaned the missing timestamps, and used SQL to find peak waiting times. I showed a chart to "
                               "the student council and they added an 8am bus, which cut average waiting time by about 10 minutes.")
    q.locator("[data-a=answer]").click()
    wait_idle(page)
    last = page.locator(".gen").last
    check("s1 answer scored with coaching", last.locator(".gmeter").count() == 1 and last.locator(".gcall").count() == 1, last.inner_text()[:200])
    check("s1 next question asked", last.locator(".gq").count() == 1)
    page.wait_for_timeout(1300)
    last.screenshot(path=SHOTS / "interview.png")
    # offer and placement guidance
    page.click(".c-journey li[data-k=offer] .btn")
    wait_idle(page)
    check("s1 offer guidance rendered", page.locator(".gen").last.locator(".gsteps li, .gcheck li").count() >= 3, page.locator(".gen").last.inner_text()[:200])
    check("s1 offer step ticks off", page.locator(".c-journey li[data-k=offer].done").count() == 1)
    # tone: a worried student
    reply, _ = ask(page, "Honestly I'm really nervous about interviews. Any advice?")
    check("s1 reassuring reply to a worried student", 10 < len(reply.split()) < 110, reply)
    reply2, _ = ask(page, "What should I do first this week?")
    check("s1 'what first' gets a guided answer", len(reply2) > 5, reply2 + " | " + page.locator(".gen").last.inner_text()[:200])
    check("s1 no console errors", not errors, errors[:3])
    json.dump({"summary": summary, "worried": reply, "first": reply2}, open(SHOTS / "s1_replies.json", "w"), indent=1)
    page.context.close()


def s2(browser):
    """No CV: typed skills, applications not pre-prepared."""
    page = new_page(browser)
    page.click("#noCvBtn")
    page.fill("#nm", "Mei Tan")
    page.fill("#em", "mei.demo@example.com")
    page.fill("#ph", "+60 12-000 0001")
    page.fill("#edu", "BA Communication, XMUM, 2024-2028")
    page.fill("#skills", "social media, content writing, photoshop, excel")
    page.fill("#projects", "Ran the Instagram page for a campus club, grew it to 1,200 followers")
    page.click("#roleChips .pick:has-text('Marketing')")
    page.uncheck("#prep")
    page.click("#startBtn")
    page.wait_for_selector("#checkPanel:not([hidden])", timeout=90000)
    check("s2 typed skills shown", page.locator("#found .sk").count() >= 3)
    page.click("#runBtn")
    page.wait_for_selector(".hero", timeout=240000)
    wait_idle(page)
    check("s2 no application tile when not requested", page.locator(".tile").count() == 3)
    check("s2 plan offers to prepare applications", page.locator(".c-journey li[data-k=apps] .btn:has-text('Prepare top 3')").count() == 1)
    check("s2 summary has no name-free greeting bug", "Mei" in page.locator(".hero .top p").inner_text(), page.locator(".hero .top p").inner_text())
    page.click(".c-journey li[data-k=apps] .btn")
    wait_idle(page)
    reply = page.locator("#feed > .row.agent .bubble").last.inner_text()
    packs = page.locator(".c-pack").count()
    check("s2 JIA asks 'all or specific' or prepares", packs >= 1 or ("all" in reply.lower() and "specific" in reply.lower()), f"{packs} packs | {reply}")
    check("s2 no console errors", not errors, errors[:3])
    page.context.close()


def s3(browser):
    """Validation and error handling."""
    page = new_page(browser)
    page.click("#startBtn")
    err = page.locator("#err").inner_text()
    check("s3 empty brief explains what's missing", "JIA needs" in err, err)
    bad = Path(__file__).parent / "notes.txt"
    bad.write_text("not a cv")
    page.set_input_files("#cvFile", str(bad))
    page.click("#roleChips .pick:has-text('Data analyst')")
    page.click("#startBtn")
    page.wait_for_function("() => document.querySelector('#err').textContent.length > 0", timeout=30000)
    err = page.locator("#err").inner_text()
    check("s3 wrong file type rejected kindly", "PDF" in err or "image" in err, err)
    page.set_input_files("#cvFile", str(APP / "demo/aina_demo_cv_two_column.pdf"))
    page.click("#startBtn")
    page.wait_for_selector("#checkPanel:not([hidden])", timeout=90000)
    for b in page.locator("#found .sk button").all():
        b.click()
    page.click("#runBtn")
    check("s3 can't run with zero skills", "at least one" in page.locator("#err2").inner_text(), page.locator("#err2").inner_text())
    page.click("#backBtn")
    check("s3 back returns to the brief", page.locator("#briefPanel:not([hidden])").count() == 1)
    r = page.request.get(URL + "/demo/..%2Funlockd%2Fllm.py")
    check("s3 demo path traversal blocked", r.status == 404, r.status)
    r = page.request.get(URL + "/files/nope/..%2F..%2F.env")
    check("s3 files path traversal blocked", r.status == 404, r.status)
    r = page.request.post(URL + "/api/tts", data={"id": "nope", "text": "hi"})
    check("s3 voice needs a session", r.status == 404, r.status)
    check("s3 no console errors", not [e for e in errors if "400" not in e], errors[:3])
    page.context.close()


def s4(browser):
    """Phone layout of the results."""
    page = new_page(browser, 390, 844, mobile=True)
    page.click("#demoBtn")
    page.wait_for_selector("#checkPanel:not([hidden])", timeout=90000)
    page.click("#runBtn")
    page.wait_for_selector(".hero", timeout=240000)
    wait_idle(page)
    sw = page.evaluate("document.documentElement.scrollWidth")
    check("s4 no sideways scroll on a phone", sw <= 390, sw)
    page.evaluate("scrollTo(0,0)")
    page.wait_for_timeout(1500)
    page.screenshot(path=SHOTS / "mobile_plan.png")
    page.context.close()


def s6(browser):
    """Role left blank: JIA picks the internship type and explains why."""
    page = new_page(browser)
    page.set_input_files("#cvFile", str(APP / "demo/aina_demo_cv_two_column.pdf"))
    page.click("#startBtn")
    page.wait_for_selector("#checkPanel:not([hidden])", timeout=90000)
    pick = page.locator("#rolePick")
    check("s6 JIA picks a role and says why", pick.is_visible() and "you already qualify for" in pick.inner_text(), pick.inner_text())
    page.click("#runBtn")
    page.wait_for_selector(".hero", timeout=240000)
    wait_idle(page)
    role = pick.inner_text().split("I picked ")[1].split(":")[0].strip()
    check("s6 mission runs for the picked role", page.locator("#mSub").inner_text().startswith(role), page.locator("#mSub").inner_text())
    check("s6 no console errors", not errors, errors[:3])
    page.context.close()


def s5(browser):
    """Voice endpoint answers with audio or a quiet fallback, never an error."""
    page = new_page(browser)
    sid = page.evaluate("SID")
    r = page.request.post(URL + "/api/tts", data=json.dumps({"id": sid, "text": "Hi, I'm JIA.", "voice": "Achird"}),
                          headers={"Content-Type": "application/json"})
    check("s5 voice returns audio or quiet fallback", r.status in (200, 204), r.status)
    page.context.close()


if __name__ == "__main__":
    pick = sys.argv[1] if len(sys.argv) > 1 else "all"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        for name, fn in [("s3", s3), ("s5", s5), ("s1", s1), ("s2", s2), ("s4", s4), ("s6", s6)]:
            if pick in (name, "all"):
                errors.clear()
                try:
                    fn(browser)
                except Exception as e:
                    check(f"{name} crashed", False, f"{type(e).__name__}: {e}")
        browser.close()
    json.dump(results, open(SHOTS / f"results_{pick}.json", "w"), indent=1)
    print(f"\n{sum(r['ok'] for r in results)}/{len(results)} checks passed")
