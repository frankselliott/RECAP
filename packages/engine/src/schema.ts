import { z } from "zod";

/**
 * Edit decision list (EDL): the versioned production source of truth.
 *
 * The AI proposes editorial decisions; this schema (plus `validateEdl`) is the
 * gate they must pass before the deterministic FFmpeg renderer will touch them.
 * Nothing in an EDL is ever executed as code or as a shell argument string.
 */

const id = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[A-Za-z0-9_-]+$/, "ids may only contain letters, digits, - and _");
const seconds = z.number().finite().nonnegative();
const hexColour = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "colour must be #RRGGBB");

export const BrandProfileSchema = z
  .object({
    id,
    version: z.number().int().positive(),
    associationId: id,
    displayName: z.string().min(1).max(120),
    colours: z
      .object({
        primary: hexColour,
        accent: hexColour,
        text: hexColour,
        background: hexColour,
      })
      .strict(),
    /** Font family names resolved through fontconfig or `fontsDir`. */
    typography: z
      .object({
        headingFont: z.string().min(1),
        bodyFont: z.string().min(1),
        /** Fallback family for scripts the primary font lacks (e.g. Bangla). */
        scriptFallbackFont: z.string().min(1).optional(),
      })
      .strict(),
    /** Path to a PNG logo inside the association's storage area. */
    logoPath: z.string().min(1).optional(),
    lowerThird: z
      .object({
        style: z.enum(["bar", "minimal"]),
        position: z.enum(["bottom-left", "bottom-center"]),
      })
      .strict(),
    captions: z
      .object({
        style: z.enum(["boxed", "outline"]),
        maxCharsPerLine: z.number().int().min(16).max(60),
        maxLines: z.number().int().min(1).max(3),
      })
      .strict(),
    endCard: z
      .object({
        durationSec: z.number().min(1.5).max(8),
        showLogo: z.boolean(),
      })
      .strict(),
    approvedTerminology: z.record(z.string(), z.string()).default({}),
    canva: z
      .object({
        /** Video brand template that receives the prepared film. */
        brandTemplateId: z.string().optional(),
        fieldMappings: z.record(z.string(), z.string()).default({}),
        /** Image brand template for the thumbnail / social graphic. */
        thumbnailTemplateId: z.string().optional(),
        thumbnailFieldMappings: z.record(z.string(), z.string()).default({}),
        /** Set only after a person has tested this template's export (timing, audio, cropping). */
        videoTemplateVerifiedBy: z.string().optional(),
      })
      .strict()
      .optional(),
    confirmedBy: z.string().optional(),
  })
  .strict();
export type BrandProfile = z.infer<typeof BrandProfileSchema>;

export const AssetSchema = z
  .object({
    id,
    associationId: id,
    /** voiceover and music are sound only: they have no picture and never appear on the video track. */
    kind: z.enum(["interview", "broll", "still", "graphic", "voiceover", "music"]),
    /** Normalised (mezzanine) media path used for rendering. Originals are preserved elsewhere. */
    path: z.string().min(1),
    durationSec: z.number().positive(),
    hasAudio: z.boolean(),
    /** Picture size; absent for sound-only assets. */
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    label: z.string().max(200).optional(),
    /** True for staged/illustrative or fixture material that must be disclosed. */
    illustrative: z.boolean().default(false),
  })
  .strict();
export type Asset = z.infer<typeof AssetSchema>;

const SourceRange = {
  assetId: id,
  sourceIn: seconds,
  sourceOut: seconds,
};

/** Interview (dialogue) audio. Defines the spine of the film; never overlaps itself. */
export const DialogueSegmentSchema = z
  .object({
    id,
    ...SourceRange,
    timelineStart: seconds,
    editorialPurpose: z.enum([
      "opening",
      "context",
      "challenge",
      "evidence",
      "explanation",
      "outcome",
      "practical-advice",
    ]),
    /** Verbatim transcript text in the original spoken language. */
    transcript: z.string().min(1).max(2000),
    language: z.string().min(2).max(16),
    gainDb: z.number().min(-24).max(12).default(0),
  })
  .strict();
export type DialogueSegment = z.infer<typeof DialogueSegmentSchema>;

/** Optional natural-sound bed (e.g. B-roll ambience) mixed beneath dialogue. */
export const AmbienceSegmentSchema = z
  .object({
    id,
    ...SourceRange,
    timelineStart: seconds,
    gainDb: z.number().min(-40).max(0).default(-18),
  })
  .strict();

/**
 * Music bed: one track that loops to the film's length, fades in and out, and dips under
 * every dialogue segment so the words stay clear.
 */
export const MusicBedSchema = z
  .object({
    id,
    assetId: id,
    sourceIn: seconds.default(0),
    gainDb: z.number().min(-40).max(0).default(-18),
    /** Extra dip under dialogue. */
    duckDb: z.number().min(-30).max(0).default(-10),
  })
  .strict();
export type MusicBed = z.infer<typeof MusicBedSchema>;

export const VideoClipSchema = z
  .object({
    id,
    /** Omit for a generated brand card (e.g. end card). */
    assetId: id.optional(),
    sourceIn: seconds.default(0),
    sourceOut: seconds.optional(),
    timelineStart: seconds,
    timelineEnd: seconds,
    role: z.enum(["a-roll", "b-roll", "end-card", "title-card"]),
    framing: z.enum(["fill", "fit"]).default("fill"),
    /** Normalised crop focus (0..1) used when filling a different aspect ratio. */
    focusX: z.number().min(0).max(1).default(0.5),
    focusY: z.number().min(0).max(1).default(0.5),
    /** Why this shot is here, in editorial terms. */
    editorialPurpose: z.string().max(300).optional(),
    /** Dialogue segment this B-roll illustrates. */
    supportsDialogueId: id.optional(),
  })
  .strict();
export type VideoClip = z.infer<typeof VideoClipSchema>;

export const CaptionSchema = z
  .object({
    id,
    start: seconds,
    end: seconds,
    text: z.string().min(1).max(200),
    dialogueId: id,
    /** If the caption is a translation, it must still point at the original words. */
    translation: z
      .object({
        language: z.string().min(2).max(16),
        machine: z.boolean(),
        reviewedBy: z.string().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type Caption = z.infer<typeof CaptionSchema>;

export const GraphicSchema = z
  .object({
    id,
    kind: z.enum(["lower-third", "title", "end-card-text", "disclosure"]),
    start: seconds,
    end: seconds,
    primaryText: z.string().min(1).max(120),
    secondaryText: z.string().max(160).optional(),
  })
  .strict();
export type Graphic = z.infer<typeof GraphicSchema>;

export const ClaimSourceSchema = z
  .object({
    id,
    claim: z.string().min(1).max(500),
    dialogueId: id.optional(),
    documentRef: z.string().max(300).optional(),
  })
  .strict();

export const OutputSchema = z
  .object({
    width: z.number().int().min(240).max(3840),
    height: z.number().int().min(240).max(3840),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30)]),
    maxDurationSec: z.number().positive().max(1800),
  })
  .strict();

export const EdlSchema = z
  .object({
    schemaVersion: z.literal(1),
    edlVersion: z.number().int().positive(),
    storyId: id,
    associationId: id,
    title: z.string().min(1).max(200),
    brand: BrandProfileSchema,
    output: OutputSchema,
    assets: z.array(AssetSchema).min(1).max(500),
    tracks: z
      .object({
        video: z.array(VideoClipSchema).min(1).max(400),
        dialogue: z.array(DialogueSegmentSchema).min(1).max(200),
        ambience: z.array(AmbienceSegmentSchema).max(100).default([]),
        music: z.array(MusicBedSchema).max(1).default([]),
      })
      .strict(),
    captions: z.array(CaptionSchema).max(1000).default([]),
    graphics: z.array(GraphicSchema).max(100).default([]),
    claimSources: z.array(ClaimSourceSchema).max(200).default([]),
    durationSec: z.number().positive(),
  })
  .strict();
export type Edl = z.infer<typeof EdlSchema>;
export type EdlInput = z.input<typeof EdlSchema>;
