import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  PLANNER_SYSTEM,
  PlanningError,
  SelectionSchema,
  planFromSelection,
  plannerBriefing,
  type PlanResult,
  type Planner,
  type PlanningInput,
} from "./editorial.js";

export const DEFAULT_PLANNER_MODEL = "claude-opus-5-5";

/**
 * AI editorial selection with Claude. The response is constrained to
 * `SelectionSchema` (structured outputs) and then re-checked by
 * `planFromSelection`, which rejects anything that does not map onto real
 * speech units or supplied footage.
 */
export class AnthropicPlanner implements Planner {
  readonly name = "anthropic";
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(cfg: { client?: Anthropic; model?: string } = {}) {
    this.client = cfg.client ?? new Anthropic();
    this.model = cfg.model ?? process.env.PLANNER_MODEL ?? DEFAULT_PLANNER_MODEL;
  }

  async plan(input: PlanningInput): Promise<PlanResult> {
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      // If a safety classifier declines, the API retries on a suitable fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: betaZodOutputFormat(SelectionSchema) },
      system: PLANNER_SYSTEM,
      messages: [
        {
          role: "user",
          content: `${plannerBriefing(input)}\n\nSelect the first cut. Return only the structured selection.`,
        },
      ],
    });
    if (response.stop_reason === "refusal") {
      throw new PlanningError("The AI planner declined this material. An editor should make the selection manually.");
    }
    if (response.stop_reason === "max_tokens") {
      throw new PlanningError("The AI planner's answer was cut off. Try again.");
    }
    const sel = response.parsed_output;
    if (!sel) throw new PlanningError("The AI planner returned an answer that did not match the expected structure.");
    return planFromSelection(input, sel, { planner: this.name, model: response.model, editorNotes: sel.editorNotes });
  }
}
