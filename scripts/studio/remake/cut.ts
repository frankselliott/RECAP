/**
 * Step 3: once the replacement files are checked, make a new first cut with the hosted worker.
 *   node --env-file=.env.hosted.local --import tsx scripts/studio/remake/cut.ts <key>
 * Step 4, after the film has been frame-checked: put the story back on the overview.
 *   node --env-file=.env.hosted.local --import tsx scripts/studio/remake/cut.ts <key> release
 */
import { createClient } from "@supabase/supabase-js";
import { assessReadiness, enqueueFirstCut } from "../../../packages/studio/src/readiness.ts";
import { HELD } from "./held.ts";

const [key, step] = process.argv.slice(2);
const held = HELD.find((h) => h.key === key);
if (!held) throw new Error("usage: cut.ts <key> [release]");
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });

if (step === "release") {
  const { data, error } = await sb.from("stories").update({ association_id: held.associationId }).eq("id", held.storyId).select("id, title");
  if (error) throw error;
  console.log("back on the overview:", data?.[0]?.title);
  process.exit(0);
}
for (let i = 0; ; i++) {
  const r = await assessReadiness(sb, held.storyId);
  const { data: bad } = await sb.from("media").select("original_name, check_report").eq("story_id", held.storyId).eq("status", "unusable");
  if (bad?.length) throw new Error(`files failed their check: ${bad.map((b) => b.original_name).join(", ")}`);
  if (r.pendingChecks === 0) {
    if (!r.technicallyComplete) throw new Error(`essential shots missing: ${r.missingEssential.map((m) => m.key).join(", ")}`);
    const queued = await enqueueFirstCut(sb, held.storyId, r.mediaVersion);
    console.log(queued ? `first cut queued (media ${r.mediaVersion})` : "a first cut for these files already exists");
    break;
  }
  if (i > 60) throw new Error("checks still running after 15 min");
  await new Promise((res) => setTimeout(res, 15000));
}
for (let i = 0; i < 120; i++) {
  const { data: s } = await sb.from("stories").select("status, next_action").eq("id", held.storyId).single();
  if (s && s.status !== "first-cut-running") { console.log(key, s.status, "·", s.next_action); break; }
  await new Promise((res) => setTimeout(res, 15000));
}
