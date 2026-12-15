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

Background stills (`bg/`), all people-free, with faces or figures blurred where any remained:
factory from Cinematic BANGLADESH (CC BY 3.0, Nishaan Ahmed), the SpoSo-Building roof (CC BY-SA 4.0, -stk,
Germany) and Face Mask B-roll (CC BY 3.0, Sam Houston State University, USA); bakery from Hà Nội và Tp. Hồ
Chí Minh nhìn từ trên cao (CC BY 3.0, 1.61 Media, cropped clear of its watermark); installers from the
Dornbirn module cleaning clips (CC BY-SA 4.0, Asurnipal, Austria), Experience Hanoi (CC BY 3.0, J W) and
Inside the White House: Solar Panels (public domain; panels only).
