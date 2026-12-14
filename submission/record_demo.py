"""Records the backup demo video (silent, with captions) by driving the real app in Edge.

Needs the server on :8000 and Playwright:  python submission/record_demo.py
Writes submission/Jia_demo_backup.webm (about 3 minutes). Uses the fictional sample student only.
Playwright video has no sound: for a version with Jia's voice, screen-record with Win+Alt+R while this runs headed.
"""
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

OUT = Path(__file__).resolve().parent
TMP = OUT / "_video_tmp"


def caption(page, text, hold=2600):
    page.evaluate("""t => { let c = document.getElementById('demo-cap');
        if (!c) { c = document.createElement('div'); c.id = 'demo-cap';
          c.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:9999;max-width:900px;'
            + 'background:#141824;color:#fff;font:600 20px/1.4 Figtree,system-ui,sans-serif;padding:12px 22px;border-radius:12px;'
            + 'box-shadow:0 8px 30px rgba(0,0,0,.25);text-align:center;transition:opacity .3s';
          document.body.append(c); }
        c.textContent = t; c.style.opacity = t ? 1 : 0; }""", text)
    page.wait_for_timeout(hold)


def idle(page, t=240):
    page.wait_for_timeout(600)
    page.wait_for_function("() => !busy", timeout=t * 1000)
    page.wait_for_timeout(600)


def glide(page, selector, hold=2600):
    page.locator(selector).first.scroll_into_view_if_needed()
    page.evaluate("s => document.querySelector(s)?.scrollIntoView({behavior:'smooth', block:'start'})", selector)
    page.wait_for_timeout(hold)


with sync_playwright() as pw:
    b = pw.chromium.launch(channel="msedge", headless=True)
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, record_video_dir=str(TMP), record_video_size={"width": 1440, "height": 900})
    page = ctx.new_page()
    page.goto("http://localhost:8000")
    page.wait_for_function("() => SID")
    page.evaluate("document.querySelector('#speak').checked = false")
    caption(page, "Meet Aina, a fictional XMUM student looking for her internship.", 3200)
    caption(page, "She gives Jia one minute: a phone photo of her CV and how far she can travel.", 3000)
    page.click("#demoBtn")
    page.wait_for_selector("#checkPanel:not([hidden])", timeout=90000)
    caption(page, "Jia reads the photo and shows the evidence for every skill it found.", 3500)
    caption(page, "Meanwhile it is already fetching today's listings from Google Jobs.", 3000)
    caption(page, "Aina checks the skills. Jia can't search until she confirms.", 2500)
    page.click("#runBtn")
    caption(page, "Every step Jia takes is shown live.", 1500)
    page.wait_for_selector(".hero", timeout=240000)
    idle(page)
    caption(page, "Her plan, at a glance: roles near her, the ones she qualifies for today, and what one project opens.", 4000)
    glide(page, ".c-jobs", 0); caption(page, "Live listings in her travel radius, ranked by fit, with exactly what each one is missing.", 4000)
    glide(page, ".c-unlock", 0); caption(page, "The Unlock engine counts which single project opens the most extra roles.", 4000)
    glide(page, ".c-pack", 0); caption(page, "Three applications ready: a tailored CV hiring software can read, and a cover letter. Nothing invented.", 4500)
    caption(page, "Aina still presses submit herself.", 2500)
    page.wait_for_function("() => !(document.querySelector('.jianote span')?.textContent || '').includes('preparing')", timeout=240000)
    idle(page)
    glide(page, ".gen[data-tag]", 0); caption(page, "Without being asked, Jia planned her project and wrote an interview cheat sheet.", 4500)
    glide(page, ".c-journey", 0); caption(page, "Her placement plan: one tap per step, ticked off as she goes.", 3500)
    caption(page, "Let's practise an interview.", 1500)
    page.locator('.c-journey li[data-k="interview"] .btn').click()
    idle(page)
    page.locator(".gq textarea").last.scroll_into_view_if_needed()
    caption(page, "A question built from this company's listing.", 3000)
    page.locator(".gq textarea").last.type("In my campus bus tracker project I cleaned 3 months of GPS data with Python and SQL, "
                                           "found the two slowest routes, and showed it in a dashboard the transport office used.", delay=18)
    page.locator(".gq [data-a=answer]").last.click()
    idle(page)
    page.evaluate("window.scrollTo({top: document.body.scrollHeight, behavior: 'smooth'})")
    caption(page, "Jia scores the answer and coaches her on how to make it stronger.", 5000)
    caption(page, "Jia: from a CV photo to a placement plan. The student stays in control.", 4000)
    caption(page, "", 500)
    video = page.video.path()
    ctx.close(); b.close()
    shutil.move(video, OUT / "Jia_demo_backup.webm")
    shutil.rmtree(TMP, ignore_errors=True)
    print("saved", OUT / "Jia_demo_backup.webm")
