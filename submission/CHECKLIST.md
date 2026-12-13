# Submission checklist (deadline 16 Dec 2026, no changes after)

## Ready
- [x] **Slides**: https://claude.ai/artifact/1JfbHqyi7zBahd6GjTN1xk (download as PPTX or PDF from the deck)
- [x] **Word proposal**: `JIA_Proposal.docx` (+ `JIA_Proposal.pdf`). Rebuild with `make_proposal.py` if anything changes
- [x] **Working prototype**: runs locally; `Dockerfile` builds and starts (OCR included) for the hosted link
- [x] **Backup demo video**: `record_demo.py` records `Pip_demo_backup.webm` (silent, with captions)
- [x] **Prepared Q&A**: `QA_prep.md` (team only)
- [x] **Evaluation numbers**: `../EVAL.md`, offline checks, browser test suite
- [x] **Tools disclosed**: last slide, proposal section 10, README

## Only your team can do these
- [ ] Fill the placeholders: team name, members, team leader (deck cover and close slides, proposal cover)
- [ ] Problem evidence: survey results and the XMUM Career Centre interview (proposal section 2, deck)
- [ ] User test with 8 to 10 students: usability score and quotes (proposal section 6)
- [ ] Turn on Gemini billing before the hosted link goes out (free tier: 10 voice clips a day, slower, and Google may use the data)
- [ ] Choose a host (Render, Railway or Fly), then ask Claude to deploy. Set `LLM_API_KEY`, `LLM_API_KEY_BACKUP`, `JSEARCH_KEY`, `DEMO_PASSCODE`, `LLM_REASONING=low` in the host's dashboard. Put the link and passcode in the slides and proposal
- [ ] On 15 Dec: `python -m unlockd.jobs seed` for a fresh stored snapshot (live search still runs on every search)
- [ ] Record a voiced version of the video: run `record_demo.py` with the browser visible and record the screen with Win+Alt+R
- [ ] Keep AI receipts, proof of payment and a usage screenshot for the RM150 refund (by 29 Dec)
- [ ] Rehearse the 10-minute pitch 5+ times; drill `QA_prep.md`
