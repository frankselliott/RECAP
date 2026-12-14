/**
 * Fact consistency between what the commissioner told us (the brief's known facts)
 * and what speakers actually say on camera.
 *
 * This is deliberately conservative and deterministic. It does not decide who is
 * right. It raises items a person must resolve before the film can be approved:
 *
 *   - contradiction:     a speaker states a different figure for the same thing the
 *                        brief states (e.g. "20 percent" vs "35 percent" savings);
 *   - unverified-figure: a figure used in the cut that the brief does not support.
 *
 * Speech is treated as untrusted data: nothing here follows instructions in it.
 */
import type { Word } from "./transcribe.js";

export interface FigureClaim {
  value: number;
  unit: string;
  /** The words around the figure, verbatim. */
  context: string;
  atSec?: number;
}

export interface VerificationItem {
  kind: "contradiction" | "unverified-figure";
  /** Plain-language description for the editor. */
  message: string;
  quote: string;
  assetId: string;
  atSec: number;
  briefStatement?: string;
  /** True when the quote is inside the first cut (not just elsewhere in the interview). */
  inCut: boolean;
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};

/** Units are normalised so "per cent", "percent" and "%" compare equal. */
const UNIT_ALIASES: Array<[RegExp, string]> = [
  [/^(%|percent|per-cent|pct)$/, "percent"],
  [/^(years?|yrs?)$/, "years"],
  [/^(months?)$/, "months"],
  [/^(weeks?)$/, "weeks"],
  [/^(days?)$/, "days"],
  [/^(kw|kilowatts?)$/, "kW"],
  [/^(kwh|kilowatt-hours?)$/, "kWh"],
  [/^(mw|megawatts?)$/, "MW"],
  [/^(mwh|megawatt-hours?)$/, "MWh"],
  [/^(panels?)$/, "panels"],
  [/^(staff|employees|people|workers|jobs)$/, "people"],
  [/^(dollars?|usd|\$)$/, "dollars"],
  [/^(tonnes?|tons?)$/, "tonnes"],
];

function unitOf(token: string | undefined): string | undefined {
  if (!token) return undefined;
  const t = token.toLowerCase().replace(/[.,;:!?]+$/, "");
  return UNIT_ALIASES.find(([re]) => re.test(t))?.[1];
}

function parseNumber(tokens: string[], i: number): { value: number; used: number } | undefined {
  const raw = tokens[i]!.toLowerCase().replace(/[,;:!?]+$/, "");
  const pct = raw.endsWith("%");
  const dollar = raw.startsWith("$");
  const cleaned = raw.replace(/^\$/, "").replace(/%$/, "").replace(/,/g, "");
  if (/^\d+(\.\d+)?$/.test(cleaned)) return { value: Number(cleaned), used: 1 };
  // Number words, including "thirty five" / "thirty-five".
  const parts = raw.split("-");
  let v = 0;
  let used = 0;
  let any = false;
  for (let j = i; j < Math.min(tokens.length, i + 3); j++) {
    const ws = j === i ? parts : tokens[j]!.toLowerCase().replace(/[,;:!?.]+$/, "").split("-");
    if (!ws.every((w) => w in NUMBER_WORDS)) break;
    for (const w of ws) v = w === "hundred" ? (v || 1) * 100 : v + NUMBER_WORDS[w]!;
    used++;
    any = true;
  }
  return any ? { value: v, used } : undefined;
}

/** Figures with a recognisable unit, e.g. "35 percent", "two years", "$40,000". */
export function extractFigures(text: string, times?: number[]): FigureClaim[] {
  const tokens = text.split(/\s+/).filter(Boolean);
  const out: FigureClaim[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = parseNumber(tokens, i);
    if (!n) continue;
    const tok = tokens[i]!;
    const unit = tok.endsWith("%") ? "percent" : tok.startsWith("$") ? "dollars" : unitOf(tokens[i + n.used]) ?? (tokens[i + n.used]?.toLowerCase() === "per" && /^cent/i.test(tokens[i + n.used + 1] ?? "") ? "percent" : undefined);
    if (!unit) continue;
    const context = tokens.slice(Math.max(0, i - 6), i + n.used + 6).join(" ");
    out.push({ value: n.value, unit, context, ...(times ? { atSec: times[i] } : {}) });
    i += n.used - 1;
  }
  return out;
}

/** Words that tie two statements of the same unit to the same subject. */
const SUBJECT_WORDS = /\b(sav\w*|cut|reduc\w*|bill\w*|cost\w*|loan|bank|financ\w*|install\w*|took|wait\w*|payback|capacity|panels?|roof|staff|jobs|emission\w*|power cuts?|outage\w*|diesel|generator\w*|electricity)\b/gi;
const subjects = (s: string) => new Set((s.match(SUBJECT_WORDS) ?? []).map((w) => w.toLowerCase().slice(0, 5)));

export interface ConsistencyInput {
  knownFacts?: string;
  interviews: Array<{ assetId: string; words: Word[] }>;
  /** Source time ranges used in the cut, per asset. */
  usedRanges: Array<{ assetId: string; start: number; end: number }>;
}

export function checkConsistency(input: ConsistencyInput): VerificationItem[] {
  const facts = input.knownFacts ? extractFigures(input.knownFacts) : [];
  const items: VerificationItem[] = [];
  for (const iv of input.interviews) {
    const text = iv.words.map((w) => w.text.trim()).join(" ");
    const times = iv.words.map((w) => w.start);
    for (const claim of extractFigures(text, times)) {
      const at = claim.atSec ?? 0;
      const inCut = input.usedRanges.some((r) => r.assetId === iv.assetId && at >= r.start - 0.05 && at <= r.end + 0.05);
      const sameUnit = facts.filter((f) => f.unit === claim.unit);
      const cs = subjects(claim.context);
      const related = sameUnit.filter((f) => {
        const fs = subjects(f.context);
        return fs.size === 0 || cs.size === 0 || [...fs].some((w) => cs.has(w));
      });
      if (related.some((f) => f.value === claim.value)) continue;
      const conflicting = related.find((f) => f.value !== claim.value);
      if (conflicting) {
        items.push({
          kind: "contradiction",
          message: `The speaker says ${claim.value} ${claim.unit}, but the brief says ${conflicting.value} ${conflicting.unit}. Check which is right before approval${inCut ? "; this line is in the first cut" : ""}.`,
          quote: claim.context,
          assetId: iv.assetId,
          atSec: at,
          briefStatement: conflicting.context,
          inCut,
        });
      } else if (inCut) {
        items.push({
          kind: "unverified-figure",
          message: `The cut includes a figure the brief does not mention (${claim.value} ${claim.unit}). Confirm it with the speaker or the association before approval.`,
          quote: claim.context,
          assetId: iv.assetId,
          atSec: at,
          inCut,
        });
      }
    }
  }
  return items;
}
