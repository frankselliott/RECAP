/**
 * Worker entry point for one first-cut job.
 *
 *   npx tsx src/cli.ts first-cut job.json
 *
 * job.json: { story, brand, uploads, mediaRoot, workDir, outputs?, disclosure? }
 * (see FirstCutOptions). The planner is Claude when Anthropic credentials are
 * present (ANTHROPIC_API_KEY, or Workload Identity Federation variables), and
 * the rule-based planner otherwise. Transcription follows TRANSCRIPTION_PROVIDER.
 */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { RuleBasedPlanner, type Planner } from "./editorial.js";
import { runFirstCut, type FirstCutOptions } from "./firstcut.js";
import { AnthropicPlanner } from "./planner-anthropic.js";
import { transcriberFromEnv } from "./transcribe.js";

function plannerFromEnv(env = process.env): Planner {
  if (env.PLANNER === "rule-based") return new RuleBasedPlanner();
  const hasAnthropic = !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || (env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID));
  return hasAnthropic ? new AnthropicPlanner() : new RuleBasedPlanner();
}

const [cmd, jobPath] = process.argv.slice(2);
if (cmd !== "first-cut" || !jobPath) {
  console.error("usage: tsx src/cli.ts first-cut <job.json>");
  process.exit(2);
}
const job = JSON.parse(await readFile(resolve(jobPath), "utf8")) as Omit<FirstCutOptions, "transcriber" | "planner">;
const report = await runFirstCut({ ...job, transcriber: transcriberFromEnv(), planner: plannerFromEnv() });
console.log(JSON.stringify(report, null, 2));
process.exit(report.status === "failed" ? 1 : 0);
