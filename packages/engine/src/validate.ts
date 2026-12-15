import { EdlSchema, type Edl } from "./schema.js";

export interface EdlIssue {
  path: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; edl: Edl }
  | { ok: false; issues: EdlIssue[] };

/** Timeline positions must agree to within one frame at 30 fps. */
const EPS = 1 / 30 + 1e-6;

/**
 * Parse and semantically validate an EDL. Rejects out-of-range timecodes,
 * missing assets, invalid timeline relationships and cross-association
 * references. Never throws on bad input.
 */
export function validateEdl(input: unknown): ValidationResult {
  const parsed = EdlSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    };
  }
  const edl = parsed.data;
  const issues: EdlIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });

  // --- tenancy ---------------------------------------------------------------
  if (edl.brand.associationId !== edl.associationId) {
    add("brand.associationId", "brand profile belongs to a different association");
  }
  const assets = new Map(edl.assets.map((a) => [a.id, a]));
  if (assets.size !== edl.assets.length) add("assets", "duplicate asset ids");
  edl.assets.forEach((a, i) => {
    if (a.associationId !== edl.associationId) {
      add(`assets.${i}.associationId`, `asset ${a.id} belongs to a different association`);
    }
  });

  const uniqueIds = new Set<string>();
  const checkUnique = (path: string, value: string) => {
    if (uniqueIds.has(value)) add(path, `duplicate id ${value}`);
    uniqueIds.add(value);
  };

  // --- duration --------------------------------------------------------------
  if (edl.durationSec > edl.output.maxDurationSec + EPS) {
    add("durationSec", `duration ${edl.durationSec}s exceeds limit ${edl.output.maxDurationSec}s`);
  }

  const checkRange = (
    path: string,
    assetId: string | undefined,
    sourceIn: number,
    sourceOut: number | undefined,
    needAudio: boolean,
  ) => {
    if (!assetId) return;
    const a = assets.get(assetId);
    if (!a) {
      add(`${path}.assetId`, `unknown asset ${assetId}`);
      return;
    }
    if (sourceOut === undefined) {
      add(`${path}.sourceOut`, "sourceOut is required for asset-backed clips");
      return;
    }
    if (sourceOut <= sourceIn) add(path, "sourceOut must be after sourceIn");
    if (sourceOut > a.durationSec + EPS) {
      add(`${path}.sourceOut`, `sourceOut ${sourceOut}s beyond asset duration ${a.durationSec}s`);
    }
    if (needAudio && !a.hasAudio) add(`${path}.assetId`, `asset ${assetId} has no audio`);
  };

  // --- video track: contiguous, non-overlapping, covers [0, duration] --------
  const video = [...edl.tracks.video].sort((a, b) => a.timelineStart - b.timelineStart);
  let cursor = 0;
  video.forEach((clip) => {
    const i = edl.tracks.video.indexOf(clip);
    const p = `tracks.video.${i}`;
    checkUnique(`${p}.id`, clip.id);
    if (clip.timelineEnd <= clip.timelineStart) add(p, "timelineEnd must be after timelineStart");
    if (Math.abs(clip.timelineStart - cursor) > EPS) {
      add(`${p}.timelineStart`, `video gap or overlap at ${cursor.toFixed(3)}s`);
    }
    cursor = clip.timelineEnd;
    const isCard = clip.role === "end-card" || clip.role === "title-card";
    if (isCard && clip.assetId) add(p, "brand cards must not reference an asset");
    if (!isCard && !clip.assetId) add(p, "a-roll/b-roll clips must reference an asset");
    if (clip.assetId) {
      const kind = assets.get(clip.assetId)?.kind;
      if (kind === "voiceover" || kind === "music") add(`${p}.assetId`, "sound-only assets cannot be shown on the video track");
      checkRange(p, clip.assetId, clip.sourceIn, clip.sourceOut, false);
      if (clip.sourceOut !== undefined) {
        const srcLen = clip.sourceOut - clip.sourceIn;
        const tlLen = clip.timelineEnd - clip.timelineStart;
        if (Math.abs(srcLen - tlLen) > EPS) {
          add(p, `source length ${srcLen.toFixed(3)}s differs from timeline length ${tlLen.toFixed(3)}s (speed changes are not supported)`);
        }
      }
    }
  });
  if (Math.abs(cursor - edl.durationSec) > EPS) {
    add("tracks.video", `video track ends at ${cursor.toFixed(3)}s but durationSec is ${edl.durationSec}s`);
  }

  // --- dialogue: non-overlapping, inside timeline -----------------------------
  const dialogue = [...edl.tracks.dialogue].sort((a, b) => a.timelineStart - b.timelineStart);
  const dialogueById = new Map(edl.tracks.dialogue.map((d) => [d.id, d]));
  let dEnd = 0;
  dialogue.forEach((d) => {
    const i = edl.tracks.dialogue.indexOf(d);
    const p = `tracks.dialogue.${i}`;
    checkUnique(`${p}.id`, d.id);
    checkRange(p, d.assetId, d.sourceIn, d.sourceOut, true);
    const a = assets.get(d.assetId);
    if (a && a.kind !== "interview" && a.kind !== "voiceover") add(`${p}.assetId`, "dialogue must come from an interview or voiceover asset");
    if (d.timelineStart < dEnd - EPS) add(`${p}.timelineStart`, "dialogue segments overlap");
    dEnd = d.timelineStart + (d.sourceOut - d.sourceIn);
    if (dEnd > edl.durationSec + EPS) add(p, "dialogue runs past the end of the film");
  });

  edl.tracks.ambience.forEach((s, i) => {
    const p = `tracks.ambience.${i}`;
    checkUnique(`${p}.id`, s.id);
    checkRange(p, s.assetId, s.sourceIn, s.sourceOut, true);
    if (s.timelineStart + (s.sourceOut - s.sourceIn) > edl.durationSec + EPS) {
      add(p, "ambience runs past the end of the film");
    }
  });

  edl.tracks.music.forEach((m, i) => {
    const p = `tracks.music.${i}`;
    checkUnique(`${p}.id`, m.id);
    const a = assets.get(m.assetId);
    if (!a) add(`${p}.assetId`, `unknown asset ${m.assetId}`);
    else {
      if (a.kind !== "music") add(`${p}.assetId`, "the music bed must come from a music asset");
      if (!a.hasAudio) add(`${p}.assetId`, `asset ${m.assetId} has no audio`);
      if (m.sourceIn >= a.durationSec) add(`${p}.sourceIn`, "music starts after the end of its file");
    }
  });

  // --- B-roll must sit over the dialogue it claims to illustrate --------------
  edl.tracks.video.forEach((clip, i) => {
    if (!clip.supportsDialogueId) return;
    const d = dialogueById.get(clip.supportsDialogueId);
    if (!d) {
      add(`tracks.video.${i}.supportsDialogueId`, `unknown dialogue ${clip.supportsDialogueId}`);
      return;
    }
    const dStart = d.timelineStart;
    const dStop = d.timelineStart + (d.sourceOut - d.sourceIn);
    if (clip.timelineStart < dStart - EPS || clip.timelineEnd > dStop + EPS) {
      add(`tracks.video.${i}`, `b-roll ${clip.id} is not within the dialogue it supports (${d.id})`);
    }
  });

  // --- captions: inside their dialogue, non-overlapping -----------------------
  const caps = [...edl.captions].sort((a, b) => a.start - b.start);
  let cEnd = 0;
  caps.forEach((c) => {
    const i = edl.captions.indexOf(c);
    const p = `captions.${i}`;
    checkUnique(`${p}.id`, c.id);
    if (c.end <= c.start) add(p, "caption end must be after start");
    if (c.start < cEnd - EPS) add(`${p}.start`, "captions overlap");
    cEnd = c.end;
    const d = dialogueById.get(c.dialogueId);
    if (!d) {
      add(`${p}.dialogueId`, `unknown dialogue ${c.dialogueId}`);
      return;
    }
    const dStop = d.timelineStart + (d.sourceOut - d.sourceIn);
    if (c.start < d.timelineStart - EPS || c.end > dStop + EPS) {
      add(p, `caption is outside the dialogue it transcribes (${d.id})`);
    }
  });

  edl.graphics.forEach((g, i) => {
    const p = `graphics.${i}`;
    checkUnique(`${p}.id`, g.id);
    if (g.end <= g.start) add(p, "graphic end must be after start");
    if (g.end > edl.durationSec + EPS) add(p, "graphic runs past the end of the film");
  });

  edl.claimSources.forEach((c, i) => {
    if (!c.dialogueId && !c.documentRef) add(`claimSources.${i}`, "claim has no source");
    if (c.dialogueId && !dialogueById.has(c.dialogueId)) {
      add(`claimSources.${i}.dialogueId`, `unknown dialogue ${c.dialogueId}`);
    }
  });

  return issues.length ? { ok: false, issues } : { ok: true, edl };
}
