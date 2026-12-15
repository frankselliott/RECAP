import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { DEFAULT_PLANNER_MODEL, FORMATS, type FormatId } from "@studio/engine";
import { BRIEF_SYSTEM, BriefSchema, StoryRequestSchema, withVoiceover, type BriefGenerator, type StoryRequest } from "./brief.js";
import { SHOT_LIBRARY } from "./shots.js";

/** Claude acting as a documentary producer. Output is constrained to BriefSchema. */
export class AnthropicBriefGenerator implements BriefGenerator {
  readonly name = "anthropic";
  private readonly client: Anthropic;
  private readonly model: string;
  constructor(cfg: { client?: Anthropic; model?: string } = {}) {
    this.client = cfg.client ?? new Anthropic();
    this.model = cfg.model ?? process.env.BRIEF_MODEL ?? DEFAULT_PLANNER_MODEL;
  }

  async generate(input: StoryRequest) {
    const req = StoryRequestSchema.parse(input);
    const fmt = FORMATS[req.format as FormatId];
    if (!fmt.enabled) throw new Error(`The ${fmt.name} format is configured but not yet developed.`);
    const shots = Object.values(SHOT_LIBRARY)
      .map((s) => `- ${s.id}: ${s.title}. ${s.whatToFilm} Why: ${s.whyUseful}`)
      .join("\n");
    const content = [
      `FORMAT: ${fmt.name}. ${fmt.summary}`,
      `Format structure: ${fmt.structure.map((s) => `${s.purpose}${s.optional ? " (optional)" : ""}: ${s.guidance}`).join(" | ")}`,
      `Accuracy risks: ${fmt.accuracyRisks.join(" ")}`,
      `CAPTURE METHOD: ${req.captureMethod}. ENTRY POINT: ${req.entryPoint}. BRIEF LANGUAGE: ${req.language}.`,
      `AVAILABLE SHOT TYPES:\n${shots}`,
      "",
      "<commissioner_input>",
      `Association: ${req.associationName}`,
      `What is happening: ${req.whatIsHappening}`,
      `Who needs to hear about it: ${req.audience}`,
      `What should happen as a result: ${req.desiredOutcome}`,
      `Target publication date: ${req.targetDate}`,
      req.knownFacts ? `Known facts (unverified): ${req.knownFacts}` : "Known facts: none supplied",
      req.existingFootage ? `Existing footage: ${req.existingFootage}` : "",
      req.interviewSubjects ? `Possible interview subjects: ${req.interviewSubjects}` : "",
      req.sensitivities ? `Sensitivities: ${req.sensitivities}` : "",
      req.outputs?.length ? `Outputs wanted (list only these in proposedOutputs): ${req.outputs.join(", ")}` : "",
      req.storyLanguage ? `Language of the finished story: ${req.storyLanguage}. Write the brief in English for the editor; any voiceover script in that language.` : "",
      req.voiceover ? "Voiceover wanted: write the voiceover field (a short opening read over pictures and a one-line closing), using only facts given here." : "No voiceover: leave the voiceover field out.",
      req.music ? "Music wanted: the film has a music bed under it; mention it in proposedOutputs." : "",
      req.storyIdea ? `Kind of story: ${req.storyIdea}` : "",
      req.interviewLanguage && req.interviewLanguage !== req.language ? `Interview language: ${req.interviewLanguage}. Write questions in English; note that subtitles need a fluent checker.` : "",
      req.products?.length ? `Products to feature, with suggested shots (use these shot ideas; keep essential shots minimal):\n${req.products.map((p) => `- ${p.name}: ${p.shots.map((sh) => `[${sh.shotType}] ${sh.whatToFilm}`).join(" ")}`).join("\n")}` : "",
      req.associationNotes ? `Notes from earlier stories with this association: ${req.associationNotes}` : "",
      "</commissioner_input>",
      req.redraftNote ? `<editor_redraft_request>\n${req.redraftNote}\n</editor_redraft_request>\nThis is a redraft: change what the editor asks for, as long as it stays within the rules.` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const res = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: betaZodOutputFormat(BriefSchema) },
      system: BRIEF_SYSTEM,
      messages: [{ role: "user", content: `${content}\n\nWrite the production brief.` }],
    });
    if (res.stop_reason === "refusal") throw new Error("The AI declined to write this brief. Use the template brief and edit it.");
    if (!res.parsed_output) throw new Error("The AI brief did not match the expected structure. Try again or use the template brief.");
    const brief = BriefSchema.parse(res.parsed_output);
    // Every brief must contain the interview; ensure shot types exist (schema already enforces the enum).
    if (!brief.shots.some((s) => s.shotType === "medium-interview" && s.status === "essential")) {
      brief.shots.unshift({ id: "s0", shotType: "medium-interview", whatToFilm: SHOT_LIBRARY["medium-interview"].whatToFilm, editorialPurpose: "Carries the story in the speaker's own words.", supportsQuestionIds: brief.interviewQuestions.map((q) => q.id), status: "essential" });
    }
    return { brief: withVoiceover(brief, req), generator: this.name, model: res.model };
  }
}
