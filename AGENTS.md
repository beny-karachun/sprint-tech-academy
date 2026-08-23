# Sprint Tech Academy — Project Instructions

These instructions are authoritative for future work in this repository. Apply them when generating or modifying chapters, lessons, slides, labs, quizzes, audio, the studio, or the course shell. Use Chapters 01 and 02 as the canonical implemented references unless the user explicitly requests a different direction: Chapter 01 for multi-platform setup, decision lessons, and data-driven labs; Chapter 02 for command demonstrations and per-scene instructor audio.

## Product direction

- Build a Hebrew, Udemy-style Linux course delivered as a polished web application.
- The course does not need to reach 40 hours. Prefer concise, high-quality lessons over padding.
- The experience is one course website/shell, with a separate HTML file for every chapter under `chapters/`.
- A lesson must never be only an audio file over one static slide. Use multiple live slides per lesson: animated diagrams, terminal typing, real commands and output, comparisons, flows, and code demonstrations.
- Slides and interactive courseware are the primary visual format. Do not assume a talking-head video or AI avatar is required.
- The production workflow is the instructor recording their own voice per slide in the studio. Do not add synthetic, cloned, cloud-TTS, or robotic fallback narration unless the user explicitly reopens that decision.
- When instructor audio is not yet available, show that no recording has been published and keep the lesson silent until per-scene recordings are published from the studio.

## Repository architecture

- `index.html` is the course shell.
- Every chapter has its own HTML file in `chapters/` and its own structured content JSON under `content/`.
- Link chapter HTML to JSON with the chapter page's `body[data-content]`; do not depend on matching filenames.
- Reuse the shared renderers and styles in `assets/chapter.js` and `assets/chapter.css`. Do not duplicate the full player/quiz/lab implementation per chapter.
- `scripts/studio_server.py` dynamically discovers chapters and lessons through `/api/course-catalog`. New chapters must work in the studio without hardcoded chapter/lesson lists.
- The main course sidebar in `index.html` still needs a corresponding chapter entry when a new chapter becomes learner-visible.
- Preserve all user recordings, generated audio, overrides, and unrelated worktree changes. Never remove media merely because it is untracked.

## Hebrew, RTL, and code direction

- All learner-facing teaching content, narration, teleprompter text, controls, feedback, labs, summaries, and explanations must be in natural Hebrew.
- The page direction is RTL, but commands, paths, prompts, flags, pipelines, filenames, terminal output, and code must always render LTR.
- Wrap inline code with semantic markup such as `<code dir="ltr">...</code>` and isolate it from Hebrew bidi flow.
- Multiple-choice answers that contain only code/paths/output must be detected or explicitly marked LTR. Verify visually that `cd ~`, `cd ..`, `ls /home`, `ls -la /etc`, `|`, `>`, and `>>` are not reversed.
- Use Hebrew typography that reads naturally; avoid literal or awkward machine-translated phrasing.

## Chapter and lesson generation standard

- Start each chapter with a clear learning promise and a visible learning path.
- Split the chapter into short, focused lessons. Each lesson should contain several timed scenes rather than one long visual.
- Every scene should have, at minimum, an accurate title, visual type, narration/teleprompter text, and start time. Add a caption, code, terminal lines, cards, nodes, or real reference image when useful.
- Keep each scene's narration tightly aligned with exactly what appears on screen. The content and timing of the teleprompter must match the slide—not merely discuss the general topic.
- When the instructor publishes a recording, the actual duration of that scene recording determines how long the slide remains visible. Never force the voice recording to fit a pre-existing slide duration.
- Prefer progressive visual explanation: concept → concrete example → terminal demonstration → recap/application.
- Include real terminal screenshots alongside illustrations when a real view materially helps the learner understand what Linux actually looks like.
- Add terminal typing animations for commands that learners must mentally simulate.
- Use precise, realistic outputs. Do not invent terminal behavior that contradicts Linux.
- End each lesson with a short recap or bridge to the next lesson.

## Narration and timing

- Author narration per scene in the chapter JSON; this text is also the teleprompter source.
- Match terminology, examples, commands, paths, and outcomes between narration and visuals.
- Avoid one recording for an entire lesson. The studio workflow is one recording/take per slide.
- The teleprompter must include a speed slider so the instructor controls reading pace.
- Scene timing is derived from published recordings. Assemble the per-scene audio into the relevant lesson track and update the scene start times from actual durations.
- Published instructor audio must become the learner player's soundtrack. Verify the learner page actually plays the selected recording and remains silent when no studio recording is published.
- When audio paths cross filesystems/devices, copy media into the project rather than relying on links that can fail with cross-device errors.

## Studio requirements

- Treat `studio.html` as the convenient course editor and recording workspace, not a one-off recorder.
- Chapter, lesson, and scene selectors must be dynamic so chapters and lessons created later automatically become available.
- The instructor must be able to choose the exact scene, record it, preview it, clean it, publish it to that scene, and replace or restore the active source.
- The selected/published take must dynamically become the soundtrack of the corresponding learner lesson/scene.
- If only some scenes have been published, the learner page must expose each available scene recording on its matching slide and clearly show the published count and which current slide is still missing. Build the continuous lesson track only after every scene is published.
- When a published scene take contains video and audio, preserve the cleaned WebM alongside the extracted MP3 and display that video as a compact picture-in-picture at the bottom-right of its matching slide. Keep it muted and synchronized to the course audio so sound is never doubled.
- Detect published video by probing the uploaded media stream, not only by trusting browser MIME metadata. If an older video take has a clean blob containing audio only, require a new DeepFilterNet pass before publication; never silently publish it as video. Bump the studio API capability version when this contract changes so stale server processes force a restart.
- For camera-and-audio takes, enable local auto-framing/tracking and background removal by default. Use the vendored MediaPipe Selfie Segmenter landscape model; do not send camera frames to a CDN or cloud processor.
- Record the processed transparent camera stream for cleanup and publication, while archiving a separate untouched camera master in IndexedDB. Expose a library download action for that raw camera master.
- Persist the camera-effect switches locally, make them visible only for camera mode, and provide an explicit unprocessed fallback warning if the local model cannot load.
- Publish camera-effect metadata with the scene. Background-removed video must render as a transparent cutout at the slide's bottom-right, without the standard dark video frame.
- Preserve the camera's native pixel dimensions and aspect ratio through auto-framing, canvas capture, preview, cleanup, publication, and learner playback. Crop to the source aspect ratio; never stretch a 4:3 or portrait source into 16:9.
- Keep the presentation preview synchronized with the selected lesson and scene.
- Preserve access to both the original recording and the DeepFilterNet-cleaned version for A/B comparison.
- Allow playback of the currently used variant directly from the local library, whether it is the source or cleaned take.
- Deletion controls must work and must not silently remove an actively published source. Provide a safe route back to the original/unpublished state.
- Do not publish an unclean source by accident when the workflow requires the cleaned version.

## Local recording storage and library

- Persist recordings locally across reloads.
- Store large audio/video blobs in IndexedDB, not `localStorage`; use `localStorage` for lightweight preferences, progress, view state, and identifiers.
- The default library view is a folder hierarchy: chapter → lesson → slide → takes.
- Keep source and cleaned variants clearly labeled, playable, downloadable, publishable, and deletable as appropriate.
- Show which variant is currently in use.
- Preserve a “restore original” or equivalent unpublish path without deleting the underlying take.

## Noise cancellation

- After every recording, automatically run local DeepFilterNet3 at the `balanced`/“מאוזן” strength.
- Keep the raw source and the cleaned output.
- Allow the user to rerun cleanup at another strength.
- Browser/WebRTC real-time noise cancellation is optional and separate. Keep it off by default when preserving a clean source for DeepFilterNet is preferable.
- The default audio-cleaning workflow must remain local; do not upload recordings to an external service without explicit approval.

## Audio gain and loudness

- Apply a 1.2x amplitude gain (20%, approximately +1.58 dB) plus an additional +2 dB to all audible course recordings, current and future. The total target is approximately +3.58 dB or 1.5107x relative to the raw source.
- Apply the gain exactly once. The canonical stage is the DeepFilterNet-cleaned output; publishing must honor its gain metadata and must only add the gain when it receives an older/unmarked clean file.
- Keep raw browser recordings unchanged as archival masters. The cleaned preview, downloaded clean file, published per-scene MP3, and assembled lesson track must all carry the 1.5107x total gain.
- On studio startup, migrate legacy cleaned blobs in IndexedDB that do not have matching gain metadata through the local gain endpoint; apply only the missing ratio (for example, +2 dB to a blob already marked 1.2x) and keep raw blobs untouched.
- Follow the gain with the shared look-ahead limiter capped at -1 dBFS so hot peaks cannot clip. Do not use automatic normalization that changes the rest of the recording.
- Never add gain while concatenating scene recordings that already carry it; assembled lessons must not be boosted twice.
- Use the shared constants in `scripts/audio_gain.py`. If the gain policy changes, update the audio revision/cache-buster and migrate existing audio through an explicit, restart-safe process.

## Labs and practice

- Every chapter needs substantial hands-on practice, not a token exercise.
- Prefer a progressive lab with roughly 12–16 or more meaningful missions grouped into stages appropriate to the chapter.
- Build from orientation/basic recall to realistic multi-command tasks and synthesis.
- Labs should validate learner actions automatically and provide a contextual hint for the next incomplete mission.
- Simulated commands must change the simulated environment when appropriate. For example, `>` overwrites/creates, `>>` appends/creates, and new files appear in listings.
- Use realistic data so lesson claims, terminal output, lab checks, and quiz answers agree exactly.

## Knowledge checks

- Include a substantial end-of-chapter knowledge check, typically around 15–16 well-designed questions.
- Mix conceptual recall with command reading, output prediction, troubleshooting, and application.
- Give immediate feedback as soon as the learner selects an answer.
- For a correct answer: mark it clearly and display a short explanation.
- For an incorrect answer: mark the chosen answer as wrong, reveal the correct answer, and display the explanation.
- Lock that question after the first selection so the recorded score reflects the first attempt. “Try again” may reset the full quiz.
- Keep a final score/completion action after all questions are answered.
- Feedback must be accessible through an `aria-live`/status region, not color alone.
- Render all code in questions and answer options LTR as specified above.

## Chapter summary

- Finish every chapter with a dedicated summary page/panel after the quiz.
- The summary should include completion stats, core concepts, a compact command/reference list, and a final synthesis or “what next” challenge.
- Include the summary as the last step in the chapter learning path and progress calculation.
- Ensure the summary step is visible when the main course sidebar is open. The learning path may shrink or scroll horizontally and should center the active step when necessary.

## Course shell and navigation

- The desktop course sidebar must be collapsible.
- Use a right-pointing arrow to close it and a left-pointing arrow to reopen it after collapse.
- Persist the collapsed state locally.
- Keep the toggle available when the sidebar is closed and hide the desktop toggle appropriately on mobile, where the mobile drawer controls apply.
- Do not restore the removed top-left “focus mode”/four-corners button.
- The sidebar's chapter list must remain independently scrollable so later chapters are reachable.

## Branding

- Use `assets/images/logo.png` as the canonical Sprint Tech Academy logo.
- Display it in the course website/shell, the recording studio, and every lesson slide.
- The source PNG has substantial white padding. Crop the whitespace at display time with an overflow-hidden responsive frame unless a properly cropped derivative is intentionally created.
- Keep the slide logo compact and non-obtrusive, with responsive sizing for standard, fullscreen, mobile, and studio-preview views.
- Provide meaningful alt text when the logo conveys the brand; do not replace it with the old generic lightning mark.

## Linux accuracy lessons already established

- `--help` is a long option with two leading hyphens; never display it as `help--` or reverse it in RTL.
- `-l` produces a long listing that includes details such as permissions, owner/group, size, and timestamp.
- `-a` includes hidden entries, including dot-prefixed names; `ls -la` combines both behaviors.
- In the course's `student` example, `~` expands to `/home/student`, not `/home`.
- `cd ..` moves to the parent directory. Demonstrations should confirm movement with `pwd`.
- The navigation demonstration should make clear that from `/home/student/projects/src`, `cd ..` leads to `/home/student/projects`, while `cd ~` leads to `/home/student`.
- Explain these distinctions in the teleprompter as well as showing them visually.
- `$` commonly represents a regular user's prompt and `#` commonly represents root, while acknowledging prompts can be customized.
- Verify every command and output locally before teaching it.
- Keep host commands and guest commands visibly distinct. For example, `wsl` runs in an elevated Windows PowerShell, `multipass` runs in the macOS host terminal, and `apt` runs inside Ubuntu.
- Treat physical installation and partitioning as destructive-risk material: require a verified backup and recovery key, recommend a live `Try Ubuntu` hardware check, distinguish virtual from physical disks, and tell learners to stop if the target or sizes are unclear.
- Match installation images to CPU architecture: `x86_64`/`amd64` for typical Intel or AMD 64-bit systems and `aarch64`/`ARM64` for Apple Silicon and other ARM64 hosts.

## UI and visual quality

- Maintain the established polished, responsive design rather than falling back to plain documents or static slide screenshots.
- Keep interactive hit targets at least 40×40 px, keyboard focus visible, headings balanced, and dynamic numbers tabular where relevant.
- Use exact CSS transition properties; do not use `transition: all`.
- Avoid visual clutter. Branding and controls must not obscure teaching content.
- Test desktop, mobile, fullscreen slides, and studio preview.

## GitHub Pages and caching

- GitHub Pages can cache HTML/CSS/JS for about ten minutes and briefly serve mismatched deployment generations.
- Keep the query-string asset version synchronized across `index.html`, every chapter HTML entry point, and `studio.html`.
- Increment the shared asset version whenever cached HTML, CSS, JavaScript, JSON, or displayed image behavior changes.
- When local and Pages renders differ, first compare the deployed commit, Pages build status, response `Last-Modified`/`ETag`, and the actual served asset checksums before changing layout code.
- Test the normal Pages URL as well as a cache-busted URL after deployment.
- Keep byte-range (`206 Partial Content`) support enabled for locally served audio and video. Browser media players must be able to seek published WebM files without downloading the entire file or remaining on an undecoded black frame.

## Validation checklist for every new chapter

1. Run `node --check` on modified JavaScript.
2. Run `jq empty` on modified content JSON.
3. Run `git diff --check`.
4. Start the project with `python3 scripts/studio_server.py`; do not validate by opening files directly.
5. Verify every lesson and scene renders, navigates, and synchronizes with audio.
6. Verify per-scene recording, automatic balanced cleanup, library persistence, playback, publishing, and restore-original behavior.
7. Complete the full lab and confirm every mission passes with realistic output.
8. Answer at least one quiz question correctly and one incorrectly; verify immediate feedback, explanation, locking, final score, reset, and LTR code.
9. Verify the chapter summary and its progress state.
10. Inspect the course shell with the sidebar open and collapsed at desktop width, plus mobile layout.
11. Inspect slide branding and content in normal, fullscreen, and studio-preview modes.
12. If deployment is in scope, verify the GitHub Pages build and served asset versions.

## Decision rule for future work

- Preserve these established decisions unless the user explicitly overrides them.
- When requirements are ambiguous, follow the Chapter 02 interaction model and visual language, then adapt the teaching content to the new topic.
- Prioritize educational correctness, scene-level narration alignment, and a smooth instructor recording workflow over adding decorative complexity.
