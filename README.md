# Rewind-but-no-skip video for Storyline 360: demo page

Static page. Deploy this folder as it is: `npx vercel deploy --prod` (vercel.json sets no build step, noindex and a strict CSP).

Fictional end client: Halden & Oake, course "Leading Through Change". The four whiteboard videos are 40-second stand-ins drawn for this page. No real client material.

## Measured

- Chrome 153.0.8010.12, real player and real MP4s: 49 of 49 checks pass (skip attempts by mouse drag, keyboard, chapters, transcript, native controls, script and fastSeek refused; rewinds allowed; resume after relaunch from the LMS objective; free seeking after completion, also after relaunch; full four-module course completion reported to the LMS; SCORM 1.2 and 2004).
- Simulation, 600 learners, 4 modules, 276 h of viewing: this build let 0 of 1,851 skip attempts through and refused 1 of 6,747 rewinds; Storyline's conditional seekbar refused 5,139 of 7,173 rewinds.
- Negative controls: 8 of 8 planted mistakes caught by the simulation's auditor.
- Unit and runtime tests: 106 of 106 checks in 6 suites, including SCORM 1.2 and 2004 writes through scorm-again with 0 errors.
- Videos: 4 x 40 s, H.264 960x540, keyframe at most every 1 s. Transcripts: 36 of 36 English and 36 of 36 French caption lines present in the PDFs.
- Page QA (Playwright + axe 4.14.1): 29 of 29 checks, 0 accessibility violations in 36 views, 1360 and 390 px, light and dark.

## Not measured

- Storyline 360 itself (Windows only): the course shell here stands in for the published Storyline player and copies its documented behaviour (GetPlayer, resume data after each slide).
- A Workday tenant: completion timing, session timeout and mobile web were not tested here.
- Safari, Firefox, iPad and iPhone. On iPhone a video can still go to Apple's full-screen player; the seeking check holds there by design, but it was not run on a device.
- Your real videos, brand guidelines and the client's feedback (they come after the NDA).
- Screen readers (NVDA, JAWS, VoiceOver): the controls carry names and states, but no screen reader was run.
