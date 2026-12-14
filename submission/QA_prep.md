# Q&A prep (team only, do not submit)

Short answers first; the second sentence is the proof you can point at.

**Is the job data real, and is it current?**
Yes. Jia pulls listings from Google Jobs through the JSearch API, which gathers Hiredly, JobStreet, LinkedIn and other Malaysian boards. When a student starts a search, Jia fetches that day's listings for their role in the background, and the results card says "Live from Google Jobs · checked just now" with how long ago each listing was posted.

**Doesn't Gemini have a knowledge cutoff?**
Gemini never supplies the facts. Listings come from the live API, matching and the Unlock numbers are computed in code, and Gemini only writes text from those results. Every number Jia says aloud is checked against the real results in our evaluation.

**What if the job API is down or out of quota?**
Jia falls back to stored listings and says so on the results card. It never shows an error page. The same applies to the AI model (backup key, then a lighter model) and to the voice (the browser's own voice).

**How do you stop it making things up on a CV?**
Every CV line must trace to evidence from the student's own CV, typed answers or GitHub. A guard in code deletes any line that claims an unproven skill. In our evaluation: 0 invented skills across all generated CVs.

**How accurate is matching?**
Skill extraction and fit are deterministic code with offline tests. Fit is the share of a listing's required skills the student has evidence for, and each match shows exactly what's missing. *(If asked for precision numbers: be honest that the hand-labelled matching study is [done / still in progress].)*

**Why doesn't it submit applications by itself?**
Students should own what goes out in their name, and portals forbid automated logins. Jia prepares everything; the student presses submit. It's enforced in code: there is no tool that sends.

**What if a listing tries to trick the AI ("ignore previous instructions…")?**
Listing and web text is passed as clearly marked untrusted data, never as instructions, and Jia has no tool that sends anything, so the worst case is a strange sentence, not an action.

**Is the data legal / what about privacy?**
Public listings only; no LinkedIn scraping (students upload their own LinkedIn PDF). CVs are processed for the session only, in line with PDPA 2010. Everything in our demo and materials is fictional.

**Why not just use LinkedIn or ChatGPT?**
LinkedIn shows listings but doesn't tell you which project opens the most of them. ChatGPT gives general advice and will happily put skills on your CV that you don't have. Jia works from today's listings near you, counts its recommendations and refuses to invent.

**What does it cost to run?**
US$0.012–0.018 in AI fees for a full search, three applications and a spoken summary, so under 10 sen per student. The model is one line to switch if a cheaper or better one appears.

**How do you make money / sustain it?**
Universities pay per student per semester (Career Centres already pay for career platforms); free for students. *(Agree a number as a team before the final.)*

**What about non-tech students?**
The skill list and project templates cover data, design, marketing and finance as well as computing. Mei, our marketing persona with no CV, runs end to end in the evaluation.

**What did you use AI tools for while building?**
Claude Code (Anthropic) as a coding assistant; it's disclosed on the slides and in the proposal with every other tool.
