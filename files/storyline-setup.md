# Adding the rewind-but-no-skip player to a Storyline 360 course

One Web Object per module slide. The folder holds the player, the video, captions and fonts, so Storyline
publishes everything together and the LMS hosts it on its own domain.

## 1. Prepare each module folder

Copy `wo/m1/` and replace:

- `video.mp4`: the module video, H.264 MP4. A keyframe every second makes rewinds land at once
  (`ffmpeg -i in.mp4 -c:v libx264 -g 24 -keyint_min 24 -sc_threshold 0 -movflags +faststart out.mp4` at 24 fps).
- `captions.en.vtt`, `captions.fr.vtt`: WebVTT captions per language.
- `chapters.en.vtt`, `chapters.fr.vtt` and `module.js`: chapter names and start times, module id (`m2`),
  variable prefix (`M2`), objective id (`video-m2`), video length in seconds.
- `poster.jpg`: first frame or a title card.
- Brand: the colour and type tokens at the top of `player.css`.

## 2. Storyline variables (Project, per module)

| Variable | Type | Default | Set by |
|---|---|---|---|
| `M1_Complete` | True/False | False | player |
| `M1_Percent` | Number | 0 | player |
| `M1_Frontier` | Number | 0 | player |
| `Lang` | Text | `en` | language buttons |

Repeat for M2, M3, M4. The player calls `parent.GetPlayer().GetVar/SetVar`, which Storyline offers to Web Objects.

## 3. Insert the Web Object

Insert > Web Object > the module folder. Display in slide, size it to the content area. Turn the player's
built-in seekbar off for these slides: the Web Object has its own controls.

## 4. Triggers

- Menu slide: set Module 2's button state to Normal when `M1_Complete` is True (likewise 3 and 4);
  show the completed state when each `Mx_Complete` is True.
- Module slide: Next is Disabled until `Mx_Complete` changes to True.
- Last module: Complete course when `M4_Complete` changes, if `M1_Complete` to `M4_Complete` are all True.

## 5. Publish for Workday

- LMS: SCORM 2004, 4th Edition. Workday's packaged content FAQ says a resumed 2nd or 3rd Edition package can
  show "You failed this packaged content lesson" and points to the 4th Edition's corrected rollup rules.
- Reporting: Completed/Incomplete. Tracking: Complete course trigger. Resume: Always resume.
- In Workday, on the lesson: Enable Completion Without Exit, so status updates when the package reports
  completion rather than when the learner exits.

## How progress is kept

The player writes one SCORM objective per module (`video-m1` ... `video-m4`): `progress_measure` (watched
stretch / length), `description` (`f=` watched up to, `p=` last position, `d=` length) and `completion_status`,
and commits every 20 s while the video plays, on pause, at the end and when the page closes. On SCORM 1.2 it uses
`score.raw` (percentage watched) and `status`, and resumes 3 s before the watched point. Storyline's own resume
data (`cmi.suspend_data`) is untouched; Storyline still sends it after each slide.

## Rules the player enforces

- Rewind, pause and move anywhere inside the stretch watched from 0:00; nothing past it.
- Every route is checked on the video's `seeking` event: the seek bar, keyboard, chapters, transcript,
  native controls switched back on, script.
- Speed up to 1.5x before completion (2x after). Faster steps are not credited.
- Within 0.5 s of the end counts as complete; then seeking is free, also after a relaunch.
