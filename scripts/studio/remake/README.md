# Remaking the four held demo stories

Four hosted demo films were held on 15 Dec 2026 because their stand-in footage showed real people
(a child at a loom, a US official, faces in shops and streets), watermarks and a YouTube end screen,
and one film's picture ended before its sound. The remake keeps every story, brief and interview
voice, and swaps only the pictures: drawings (rough.js, `../sketch/draw.cjs`) over real, people-free
frames taken from the same openly licensed clips (sources and licences: docs/DEMO-FOOTAGE.md on the
hosted build). Supporting clips go silent, so no stand-in sound with real voices remains.

1. `export.ts` (read-only): each story's files, plan and EDL to ~/Documents/recap-remake/<key>/.
2. Drawings: copy `bg/` and the sample's stills to `<work>/bg/`, then
   `node ../sketch/draw.cjs <work> f_interview,f_roof,...` (pumps reuses the sample's scenes).
3. `python3 make-files.py <export> <work>/png`: one drawn file per original, same length, plus manifest.json.
4. `replace.ts <key> <dir>` (dry run), then `... apply`: new media rows, old ones marked replaced (files kept), checks queued.
5. `cut.ts <key>`: waits for the checks and queues the first cut on the hosted worker.
6. After a frame check: `cut.ts <key> release` puts the story back on the overview.

Background stills (`bg/`) are people-free frames, with any remaining small figures blurred, taken from the
stories' own stand-in clips. Those clips, their authors and licences (CC0, public domain, CC BY 3.0 and
CC BY-SA 4.0) are listed in docs/DEMO-FOOTAGE.md on the hosted build; credit them alongside the films.
The bakery stills are cropped clear of the source's watermark.
