/**
 * Story formats guide the editorial approach without imposing a conclusion.
 * Two are fully implemented; the others are configured but disabled until the
 * first two are proven with real stories.
 */
export type FormatId = "member-story" | "deal-barrier" | "policy-explainer" | "market-opportunity" | "association-achievement";

export interface StoryFormat {
  id: FormatId;
  name: string;
  enabled: boolean;
  summary: string;
  /** The question the film should help the audience answer. */
  centralQuestionPrompt: string;
  /** Suggested shape, in order. Purposes map to the engine's excerpt purposes. */
  structure: Array<{ purpose: "opening" | "context" | "challenge" | "evidence" | "explanation" | "outcome" | "practical-advice"; guidance: string; optional?: boolean }>;
  /** Things an editor should watch for so the story does not mislead. */
  accuracyRisks: string[];
  targetDurationSec: { min: number; ideal: number; max: number };
}

export const FORMATS: Record<FormatId, StoryFormat> = {
  "member-story": {
    id: "member-story",
    name: "Member story",
    enabled: true,
    summary: "A business or person explaining a practical clean energy experience in their own words.",
    centralQuestionPrompt: "What did this person or business actually do, and what happened as a result?",
    structure: [
      { purpose: "opening", guidance: "The speaker introduces the situation in a sentence the audience recognises." },
      { purpose: "challenge", guidance: "The practical problem or decision they faced, in their words." },
      { purpose: "evidence", guidance: "What changed, with any figures the speaker states and the association can verify.", optional: true },
      { purpose: "outcome", guidance: "Where things stand now, including what is still uncertain." },
      { purpose: "practical-advice", guidance: "What they would tell a peer considering the same step.", optional: true },
    ],
    accuracyRisks: [
      "Savings or output figures stated without a source document.",
      "Implying the association or RECAP caused an outcome it only supported.",
      "Presenting one business's experience as typical of the market.",
    ],
    targetDurationSec: { min: 45, ideal: 75, max: 120 },
  },
  "deal-barrier": {
    id: "deal-barrier",
    name: "Deal barrier",
    enabled: true,
    summary: "A business, investor or expert explaining what is helping or preventing a clean energy opportunity from progressing.",
    centralQuestionPrompt: "What specifically is helping or holding back this opportunity, and what would change it?",
    structure: [
      { purpose: "opening", guidance: "Name the opportunity and why it matters, briefly." },
      { purpose: "context", guidance: "Where the deal or project currently stands.", optional: true },
      { purpose: "challenge", guidance: "The specific barrier or enabler, described concretely (a rule, a cost, a process)." },
      { purpose: "explanation", guidance: "Why it has this effect, from someone who deals with it directly." },
      { purpose: "outcome", guidance: "What would need to change, or what has changed, without overstating certainty." },
    ],
    accuracyRisks: [
      "Attributing a barrier to a named government body without an on-record source.",
      "Presenting a speaker's opinion as established fact.",
      "Commercially sensitive figures shared without permission to publish.",
    ],
    targetDurationSec: { min: 45, ideal: 90, max: 150 },
  },
  "policy-explainer": {
    id: "policy-explainer",
    name: "Policy explainer",
    enabled: false,
    summary: "Configured, not yet developed: explains a policy change and what it means for members.",
    centralQuestionPrompt: "What changed, and what does it mean in practice for members?",
    structure: [],
    accuracyRisks: ["Paraphrasing a regulation inaccurately."],
    targetDurationSec: { min: 45, ideal: 90, max: 150 },
  },
  "market-opportunity": {
    id: "market-opportunity",
    name: "Market opportunity",
    enabled: false,
    summary: "Configured, not yet developed: describes an emerging market opportunity.",
    centralQuestionPrompt: "What is the opportunity, for whom, and what evidence supports it?",
    structure: [],
    accuracyRisks: ["Market size figures without a source."],
    targetDurationSec: { min: 45, ideal: 90, max: 150 },
  },
  "association-achievement": {
    id: "association-achievement",
    name: "Association achievement",
    enabled: false,
    summary: "Configured, not yet developed: records something the association achieved with its members.",
    centralQuestionPrompt: "What did the association achieve, and who benefits?",
    structure: [],
    accuracyRisks: ["Claiming sole credit for a shared result."],
    targetDurationSec: { min: 30, ideal: 60, max: 90 },
  },
};
