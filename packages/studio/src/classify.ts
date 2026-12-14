/**
 * Suggested classification for bulk-delivered clips, so a film crew never has
 * to label dozens of files. Uses only filename, technical metadata and (when
 * available) how much speech the clip contains. It is a SUGGESTION with its
 * reasons recorded; editors can correct it. It never infers identity,
 * ownership, location or commercial status from what a clip looks like.
 */

export interface ClipFacts {
  name: string;
  durationSec: number;
  hasVideo: boolean;
  hasAudio: boolean;
  width?: number;
  height?: number;
  /** Seconds of detected speech, if transcription has run. */
  speechSec?: number;
}

export interface Classification {
  role: "interview" | "supporting" | "document";
  shotType?: string;
  confidence: "high" | "medium" | "low";
  reasons: string[];
}

const NAME_HINTS: Array<[RegExp, string, Classification["role"]]> = [
  [/\b(int|interview|intvw|sync|a[-_ ]?cam|talking)\b/i, "medium-interview", "interview"],
  [/\b(wide|ws|establish|gv|exterior|ext)\b/i, "wide-establishing", "supporting"],
  // "Close-up" alone is ambiguous (a face or a part); it means an interview only when speech is detected.
  [/\b(detail|insert|macro|ecu|cu|closeup|close[-_ ]?up)\b/i, "detail", "supporting"],
  [/\b(solar|panel|pv|inverter|battery|roof|install)\b/i, "infrastructure", "supporting"],
  [/\b(work|activity|action|process|staff)\b/i, "activity", "supporting"],
  [/\b(nat|natsound|ambience|ambient|wildtrack|atmos)\b/i, "natural-sound", "supporting"],
];

export function suggestClassification(c: ClipFacts): Classification {
  const reasons: string[] = [];
  if (!c.hasVideo || /\.(pdf|png|jpe?g|heic)$/i.test(c.name)) {
    return { role: /\.pdf$/i.test(c.name) ? "document" : "supporting", shotType: /\.pdf$/i.test(c.name) ? "document-graphic" : undefined, confidence: "medium", reasons: ["Not a video file"] };
  }
  const stem = c.name.replace(/\.[^.]+$/, "").replace(/[_.-]+/g, " ");
  const hint = NAME_HINTS.find(([re]) => re.test(stem));
  if (hint) reasons.push(`File name suggests ${hint[1].replace("-", " ")}`);
  const speechy = c.speechSec != null ? c.speechSec / Math.max(1, c.durationSec) > 0.35 && c.speechSec > 20 : undefined;
  if (speechy === true) reasons.push(`${Math.round(c.speechSec!)} s of speech detected`);
  if (speechy === false) reasons.push("Little or no speech detected");
  const long = c.durationSec >= 90 && c.hasAudio;
  if (long) reasons.push("Long clip with sound");

  const closeUp = /\b(cu|closeup|close[-_ ]?up)\b/i.test(stem) && !/\b(ecu|detail|insert|macro)\b/i.test(stem);
  if (speechy || (hint?.[2] === "interview" && speechy !== false)) {
    return { role: "interview", shotType: hint?.[2] === "interview" ? hint[1] : closeUp ? "close-interview" : "medium-interview", confidence: speechy && hint?.[2] === "interview" ? "high" : "medium", reasons };
  }
  if (hint) return { role: hint[2] === "interview" ? "supporting" : hint[2], shotType: hint[2] === "interview" ? undefined : hint[1], confidence: "medium", reasons };
  if (long && speechy === undefined) return { role: "interview", shotType: "medium-interview", confidence: "low", reasons };
  reasons.push("Short clip; treated as supporting footage");
  return { role: "supporting", confidence: "low", reasons };
}
