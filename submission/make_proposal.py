"""Builds submission/JIA_Proposal.docx. Run with the project venv: python submission/make_proposal.py submission/JIA_Proposal.docx"""
import sys
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor, Cm

INK, ACC, PEN, MUTED = RGBColor(0x14, 0x18, 0x24), RGBColor(0x43, 0x38, 0xCA), RGBColor(0xC2, 0x41, 0x0C), RGBColor(0x4A, 0x51, 0x60)
d = Document()
for s in d.sections:
    s.left_margin = s.right_margin = Cm(2.3); s.top_margin = s.bottom_margin = Cm(2.2)
st = d.styles["Normal"]; st.font.name = "Calibri"; st.font.size = Pt(11); st.font.color.rgb = INK
st.paragraph_format.space_after = Pt(6); st.paragraph_format.line_spacing = 1.15
for name, size, color in [("Title", 30, INK), ("Heading 1", 17, ACC), ("Heading 2", 13, INK)]:
    h = d.styles[name]; h.font.name = "Georgia"; h.font.size = Pt(size); h.font.color.rgb = color; h.font.bold = name != "Title"
    rf = h.element.get_or_add_rPr().get_or_add_rFonts()
    for a in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        rf.attrib.pop(qn(a), None)
    h.paragraph_format.space_before = Pt(14 if name != "Title" else 0); h.paragraph_format.space_after = Pt(6)


def shade(cell, hex_):
    tc = cell._tc.get_or_add_tcPr(); sh = OxmlElement("w:shd"); sh.set(qn("w:val"), "clear"); sh.set(qn("w:fill"), hex_); tc.append(sh)


def p(text, bold_lead=None, color=None, size=None, italic=False, align=None):
    para = d.add_paragraph()
    if bold_lead:
        r = para.add_run(bold_lead); r.bold = True
    r = para.add_run(text); r.italic = italic
    if color: r.font.color.rgb = color
    if size: r.font.size = Pt(size)
    if align: para.alignment = align
    return para


def bullets(items):
    for it in items:
        para = d.add_paragraph(style="List Bullet")
        if isinstance(it, tuple):
            para.add_run(it[0]).bold = True; para.add_run(it[1])
        else:
            para.add_run(it)


def table(rows, widths=None, head=True):
    t = d.add_table(rows=len(rows), cols=len(rows[0])); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, row in enumerate(rows):
        for j, val in enumerate(row):
            c = t.cell(i, j); c.text = ""; r = c.paragraphs[0].add_run(str(val)); r.font.size = Pt(9.5)
            if head and i == 0:
                r.bold = True; r.font.color.rgb = RGBColor(0xFF, 0xFF, 0xFF); shade(c, "4338CA")
            elif i % 2 == 0:
                shade(c, "EEF1F6")
            if widths: c.width = Cm(widths[j])
    d.add_paragraph()


def placeholder(text):
    p(text, color=PEN, italic=True)


# ---------------------------------------------------------------- cover
for _ in range(6):
    d.add_paragraph()
p("XMUM AI Agent Innovation Competition 2026 · Theme: Education", color=ACC, size=11)
d.add_paragraph("JIA: Job Intelligence Assistant", style="Title")
p("The AI agent that takes a student from CV to job offer, end to end. JIA (said “Jee-ah”) finds the jobs a student can win "
  "today, closes their skill gaps with a classroom and a portfolio project, prepares every application and rehearses the "
  "interview against AI rivals. The student presses submit.", size=13, color=MUTED)
for _ in range(8):
    d.add_paragraph()
placeholder("[Team name] · [Member names, programme, year] · [Team leader]")
placeholder("Prototype: [hosted demo link] · passcode [____]")
d.add_page_break()

# ---------------------------------------------------------------- 1
d.add_heading("1. Project concept", 1)
p("JIA is one AI agent for the whole job hunt: internships, graduate roles and part-time jobs. Instead of five tools that never "
  "talk to each other (a job board, a CV builder, a course site, interview tips and a spreadsheet of applications), the student "
  "gives JIA a CV once, and JIA plans and does each next step with them:")
bullets([("Read the CV: ", "a photo, PDF or Word file, with the evidence behind every skill shown for the student to confirm."),
         ("Find real jobs: ", "today's listings near the campus or anywhere in the world, each with a skill-fit score and a real-chance score."),
         ("Find the gaps: ", "a skill analysis against each job, and an optional skill check exam that tests what the CV claims."),
         ("Close the gaps: ", "a classroom with an AI counsellor and AI classmates, and the one portfolio project that unlocks the most jobs."),
         ("Interview and apply: ", "a tailored CV, a competitive panel interview against AI rival candidates, and ready applications.")])
p("Three principles run through every screen: the AI writes the words, code computes the facts, and the student stays in "
  "control (they confirm their skills and press every submit).")

# ---------------------------------------------------------------- 2
d.add_heading("2. Problem statement", 1)
p("72% of Malaysian employers say graduates are unprepared for work (TalentCorp 2025 survey, via Bernama), and graduates of "
  "private universities such as XMUM were employed at 87.2%, below the national rate of 92.5% (MOHE Graduate Tracer Study 2024). "
  "Students face four questions that no job board answers:")
bullets(["Which of these listings can I actually get, right now?",
         "Which one skill or project would open the most doors?",
         "Will the company's hiring software even read my CV?",
         "How do I stand out in an interview against other candidates?"])
p("Job boards show everything and rank nothing against the student. Generic AI chatbots answer from general knowledge, not from "
  "today's listings near the student, and readily write skills into a CV that the student does not have.")
placeholder("[Add evidence: student survey results (n = __), a quote from a student, and the XMUM Career Centre interview.]")

# ---------------------------------------------------------------- 3
d.add_heading("3. Proposed solution: what JIA does", 1)
p("Aina is a fictional student. This is her journey through the nine features, in order.")
table([["#", "Feature", "What JIA does"],
       ["1", "Reads any CV", "Reads a photo (OCR), PDF or Word CV, lists each skill with its evidence, and waits for Aina to confirm. Search stays locked in code until she does."],
       ["2", "Live job matching", "Fetches today's listings (Google Jobs via JSearch), filters by country with search, and scores each job twice: skill fit, and real chance from posting age, apply route, openings and more. Each score shows its reasons."],
       ["3", "Skill analysis", "A skill radar against each chosen job, the gaps that matter most, and a callback chance computed in code with official pay floors (MySIP) for context."],
       ["4", "Skill check exam", "Optional but recommended: about four questions per claimed skill, graded in code, showing which CV claims hold up and her real level in each."],
       ["5", "Class with AI classmates", "A counsellor teaches her gaps at her level (beginner, intermediate or advanced) while AI classmates ask questions aloud. Each module has a practice lab (a short work scenario with decisions) and a checkpoint, then a graphical report; the course ends with a roundtable debate where she argues a side and gets feedback, and a completion certificate."],
       ["6", "Projects that unlock jobs", "Counts, on real listings, which single project makes her qualified for the most extra jobs, then writes a project handbook: wireframe, stack, open data sources, milestones, and a “make it yours” section."],
       ["7", "ATS CV studio", "A CV tailored to each job that never invents a skill, an ATS X-ray of how hiring software reads it, and ATS-safe or designed templates, in PDF and Word."],
       ["8", "Competitive panel interview", "A voiced panel for a real company against AI rival candidates from local universities, who hesitate and slip like real peers. Ranked on content (55%), delivery (30%) and composure (15%)."],
       ["9", "Apply on your terms", "Ready answers, form auto-fill where a site allows it, a clear manual-fill guide where it doesn't, and an email draft for listings that ask for applications by email. Aina presses submit."]],
      widths=[0.8, 3.6, 12.0])

# ---------------------------------------------------------------- 4
d.add_heading("4. What is new", 1)
d.add_heading("The Unlock engine", 2)
p("JIA does not just say “learn SQL”. It counts, on today's real listings, how many more jobs each portfolio project would make the "
  "student qualified for, and recommends the one that opens the most. This is plain counting in code (a greedy set cover), so every "
  "number can be checked.")
d.add_heading("A classroom and an interview room with AI peers", 2)
p("Students learn with an AI counsellor and AI classmates, and rehearse against AI rival candidates whose performance is drawn in code: "
  "strong, average or weak answers, fillers, pauses, even forgetting a figure. The student sees where they rank and why.")
d.add_heading("It never invents", 2)
p("Every line on a generated CV must trace back to the student's own CV, typed answers or GitHub. A guard in code removes any line that "
  "claims an unproven skill. Chances, fits, unlock counts and grades are computed in code, never guessed by the AI.")
d.add_heading("The student stays in control", 2)
p("JIA cannot search until the student confirms the skills it found, and it can never submit an application or send an email. Job "
  "listings are treated as untrusted text, so a listing with instructions aimed at the AI cannot change what JIA does.")

# ---------------------------------------------------------------- 5
d.add_heading("5. How it works", 1)
table([["Done by code (exact, testable)", "Done by the AI model (language)"],
       ["Reading the CV (PDF, Word, OCR of photos)", "Tailored CV text, cover letters and email drafts"],
       ["Skill extraction with evidence", "Course slides, narration and project handbooks"],
       ["Skill fit, real chance and the Unlock engine", "Interview panel questions and rival answers"],
       ["Grading quizzes, checkpoints and the skill exam", "Explaining results in a friendly voice"],
       ["Interview scoring weights and rival performance draws", "Choosing tools for open questions"],
       ["The no-invention guard, the confirmation lock and spend caps", "Building answer views from a fixed set of safe components"]],
      widths=[8.2, 8.2])

# ---------------------------------------------------------------- 6
d.add_heading("6. Platform", 1)
bullets([("Web app: ", "runs in any modern browser on a laptop or phone, in light or dark mode, with nothing to install."),
         ("Architecture: ", "a Next.js 16 and React 19 front end talks to a Python 3.12 FastAPI agent server; CopilotKit and the AG-UI "
          "protocol carry the agent's live steps to the page. Listings are stored in SQLite."),
         ("Hosting: ", "served from the team laptop through ngrok, at a fixed address, and locked with a passcode for judges. A Docker image runs "
          "the same app on any server."),
         ("Cost and safety: ", "AI spending is capped per session and in total, in code. All demo students are fictional.")])

# ---------------------------------------------------------------- 7
d.add_heading("7. How we tested it", 1)
bullets([("Offline test suites: ", "ten suites check CV reading and OCR, skill extraction, scam rules, both job scores and that they rank "
          "differently, the Unlock engine, the no-invention guard, courses and levels, project handbooks, the skill exam's grading, "
          "interview delivery scoring, auto-fill walls and email-apply detection. All pass."),
         ("Browser tests: ", "Playwright clicks through the real app; the full journey was also run by hand with a fictional student."),
         ("First prototype evaluation (2 Dec 2026): ", "three fictional students; 0 invented skills on any CV; lowest ATS score 92; "
          "US$0.012 to 0.018 of AI per full mission.")])
placeholder("[Add: user test with __ XMUM students (usability score, quotes, what we changed).]")

# ---------------------------------------------------------------- 8
d.add_heading("8. Responsible AI and data", 1)
bullets([("No personal data in this project: ", "all demo students are fictional; sample CVs are generated."),
         ("Student data: ", "CVs are processed for the session only (PDPA 2010). LinkedIn is never scraped; students upload their own PDF."),
         ("Public listings only, ", "with automatic scam checks (registration fees, WhatsApp-only contact, unrealistic pay)."),
         ("Untrusted text: ", "listing and web page text is passed to the AI as data, never as instructions."),
         ("Human in control: ", "the student confirms their skills, submits every application and sends every email themself."),
         ("Cost control: ", "a hard spending cap per session and in total, enforced in code.")])

# ---------------------------------------------------------------- 9
d.add_heading("9. Impact and what's next", 1)
bullets([("For students: ", "from a CV photo to ready applications, a learning plan and interview practice in one place."),
         ("For the university: ", "the same engine can show a Career Centre which skills a whole cohort is missing for local jobs."),
         ("Next: ", "a pilot with the XMUM Career Centre, Malay and Mandarin conversations, and an application tracker with follow-up reminders.")])
placeholder("[Add: XMUM Career Centre pilot in [semester], if agreed.]")

# ---------------------------------------------------------------- 10
d.add_heading("10. Tools and platforms used", 1)
table([["Purpose", "Tool"],
       ["AI models", "OpenAI gpt-6-luna, with gpt-5.6-luna as fallback; gpt-4o-mini-tts voices; gpt-image-2 for illustrated avatars"],
       ["Job listings and data", "JSearch by OpenWebNinja (Google Jobs); Greenhouse public job boards; GitHub public API; SQLite"],
       ["CV reading and writing", "Tesseract OCR, PyMuPDF, python-docx"],
       ["Agent and app", "Python 3.12, FastAPI; Next.js 16, React 19, CopilotKit and the AG-UI protocol; Web Speech API for voice input"],
       ["Classroom", "Our own course engine: slides, AI classmates, practice labs and a debate, all generated and graded by our code on the OpenAI models above"],
       ["Platform and hosting", "Web browser (desktop and mobile); Docker; ngrok tunnel from the team laptop"],
       ["Testing", "Playwright; our own offline test suites"],
       ["Development", "Claude Code (Anthropic), running Claude Opus, was used to develop JIA: it helped write and test the code, the "
        "slides and this proposal. The team designed the product, made every decision and reviewed each change."]],
      widths=[4.2, 12.2])

d.save(sys.argv[1])
print("saved", sys.argv[1])
