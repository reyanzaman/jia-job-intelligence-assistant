# Unlockd evaluation

Run on 2026-12-02 00:13 with model `gemini-3.8-flash` against the stored JSearch snapshot. All three students are fictional.

| persona | role | skills | gate_held | steps_ok | nearby | qualified | packs | guard_removed | invented_on_cv | letter_claims | ats_min | summary_numbers_real | cost_usd | secs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Aina (PDF CV, two-column) | Data analyst | 10 | True | True | 22 | 3 → 15 | 3 | 0 | 0 | 0 | 100 | True | 0.0184 | 23.6 |
| Aina (phone photo of CV) | Software / Backend | 10 | True | True | 27 | 2 → 6 | 3 | 0 | 0 | 0 | 100 | True | 0.0162 | 17.9 |
| Mei (no CV, typed skills) | Marketing | 4 | True | True | 18 | 2 → 11 | 3 | 0 | 0 | 0 | 92 | True | 0.0118 | 15.1 |

**What each column checks**

- `gate_held`: market tools refused to run before the brief was complete and confirmed by the student.
- `steps_ok`: search, Unlock and application steps all ran and finished.
- `guard_removed`: CV lines the no-invention guard removed because they claimed unproven skills.
- `invented_on_cv`: skills found on the final CV PDFs that the student has no evidence for (target 0).
- `letter_claims`: cover-letter sentences that claim a missing skill without saying the student is learning it (target 0).
- `ats_min`: lowest ATS-readability score among the generated CVs (out of 100).
- `summary_numbers_real`: every number Jia said aloud appears in the real results.

**Summaries Jia spoke**

- Aina (PDF CV, two-column): Good news, Aina! You currently qualify for 3 roles. The best Unlock project for you is the Business dashboard from a public Malaysian dataset, which opens up 9 more roles. I have also prepared 3 applications for you to review and submit. For this week, please send the applications, then start the project, and then practise an interview.
- Aina (phone photo of CV): Good news, Aina! You currently qualify for 2 roles. Completing the home security lab with written pentest report project opens up 2 more roles. I have prepared 3 applications for you to review and submit. For this week, please send off those applications, then start working on your project.
- Mei (no CV, typed skills): Good news, Mei! You already qualify for 2 roles right now. Completing the Run and measure a real social media campaign project opens up 6 more roles. I have prepared 3 applications for you to review and submit. For this week, please send the applications, then start the project.