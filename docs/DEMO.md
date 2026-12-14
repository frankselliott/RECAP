# Leadership demo guide

The demo is at **`/demo`**. It needs no account, and it reads only the static files in `apps/web/public/demo/`. It can't reach the database, private storage, the worker or Canva, so a stranger with the link can't see private footage or start any processing (`scripts/studio/e2e-demo.ts` checks this).

## What leadership sees

| Entry point | What it is | Label on screen |
| --- | --- | --- |
| **Watch a completed story** (`/demo/story`) | The approved film (landscape and vertical), the original brief and shot list, the footage that was supplied, the fact check, both versions with what changed, the three approvals, and the publication package: written story, social drafts, story sheet and downloads. | "Completed example" |
| **Experience the workflow** (`/demo/workflow`) | The six steps from idea to package, plus screens of the signed-in editor app from the same run. | "Simulated" |
| **Try the contributor's phone assignment** (`/demo/workflow/contributor`) | The real contributor screen with uploads switched off. Visitors pick any video or photo and see progress, the automatic check and the "finished" step. Files never leave their device. | "Simulated demo" |

Every page carries the banner "Illustrative demonstration. Fictional association, computer voice and test footage. Not a real story and not an official RECAP product." The "What you are looking at" box on `/demo` separates completed examples, simulated demos and live processing. Live processing happens only in the signed-in editor app.

## Suggested 5-minute walk-through

1. On `/demo`, explain the three kinds of material in the "What you are looking at" box.
2. Open **Watch a completed story** and play the vertical film. Every word is the speaker's own.
3. Scroll to **Fact check**. The brief said 9 months and the speaker said 6. Story Studio flagged it, and an editor confirmed it before approval.
4. Show **Versions**: version 2 fixed a misheard word ("correct" → "collect"), named the speaker and dropped a weak opening, without anyone filming again.
5. Show the **package**: the written story and social posts quote the speaker word for word and add no figures. Nothing is posted automatically.
6. Hand someone a phone with **Experience the workflow → Open the assignment**, and have them add a clip and press "I've finished".

## How the completed example was made

`scripts/studio/build-demo.ts` runs the real pipeline against the local stack:

1. Brief.
2. Contributor uploads through the phone API.
3. Automatic checks.
4. First cut.
5. Fact check confirmed.
6. Focused revision (version 2).
7. RECAP, association and featured-organisation approvals, through the same rules engine as the web pages.
8. Package.
9. Export to `apps/web/public/demo/solar-food-line/`. The films are re-encoded as smaller web copies (about 4 MB in total).

Every word, film and file comes from that run. To rebuild it:

```bash
npx tsx scripts/studio/build-demo.ts      # needs the local stack and `next start` with /demo
npm run build -w @studio/web              # the demo pages are static: rebuild after exporting
npx tsx scripts/studio/e2e-demo.ts
```

## Limitations to say out loud

- **The footage is synthetic.** It's a computer voice reading a fictional script over test patterns, so the film shows the pipeline, not production quality. An outstanding example needs a **real, consented story** from an association. Run the same script against that story when one exists. Unrelated stock footage was deliberately not used as a stand-in.
- **No AI selection.** The editorial selection was made by the rule-based planner because no Anthropic key was configured. The film says so.
- **No Canva cards.** The example's social cards weren't made with Canva, because Story Studio's own Canva connection hasn't been run yet. The disclosure line says the film was made with FFmpeg.
- **Fictional names.** The approvals were recorded by fictional demo accounts on a local stack.
