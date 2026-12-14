import "server-only";
import { AnthropicBriefGenerator, TemplateBriefGenerator, type BriefGenerator } from "@studio/core";

/** Claude when Anthropic credentials are configured on the server, otherwise the format template. */
export function briefGenerator(): BriefGenerator {
  const e = process.env;
  const hasAnthropic = !!(e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN || (e.ANTHROPIC_FEDERATION_RULE_ID && e.ANTHROPIC_ORGANIZATION_ID));
  return hasAnthropic && e.BRIEF_GENERATOR !== "template" ? new AnthropicBriefGenerator() : new TemplateBriefGenerator();
}
