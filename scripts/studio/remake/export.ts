/**
 * Step 1 of remaking the four held demo stories: read-only export of what each one holds now.
 * Writes, per story, media.json (each file's role, shot, speaker and licence note), the latest
 * editorial plan and EDL, and a copy of every file, so new pictures can be drawn over real,
 * people-free frames and the original interview sound can be kept. Changes nothing on hosted.
 *
 *   node --env-file=.env.hosted.local --import tsx scripts/studio/remake/export.ts ~/Documents/recap-remake
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { objectStore } from "../../../packages/studio/src/storage.ts";
import { HELD } from "./held.ts";

const out = process.argv[2] ?? `${process.env.HOME}/Documents/recap-remake`;
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const st = objectStore(sb);
for (const h of HELD) {
  const dir = join(out, h.key); mkdirSync(join(dir, "files"), { recursive: true });
  const { data: story } = await sb.from("stories").select("id, title, status, association_id").eq("id", h.storyId).single();
  const { data: media, error } = await sb.from("media").select("id, original_name, role, status, storage_path, speaker_name, speaker_role, description, comment, size_bytes, media_requirements(requirement_id, shot_requirements(key, shot_type, what_to_film))").eq("story_id", h.storyId).neq("status", "replaced").order("created_at");
  if (error) throw error;
  const { data: render } = await sb.from("renders").select("id, report, created_at").eq("story_id", h.storyId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const files = ((render?.report as { files?: Record<string, string> } | null)?.files) ?? {};
  for (const name of ["editorial-plan.json", "edl.json"]) if (files[name]) writeFileSync(join(dir, name), await st.get(files[name]!));
  for (const m of media ?? []) {
    const file = `${String(m.id).slice(0, 8)}-${m.original_name.replace(/[^A-Za-z0-9._-]+/g, "_")}`;
    writeFileSync(join(dir, "files", file), await st.get(m.storage_path));
    (m as Record<string, unknown>).file = file;
  }
  writeFileSync(join(dir, "media.json"), JSON.stringify({ story, renderId: render?.id ?? null, media }, null, 2));
  console.log(h.key, story?.status, `${media?.length ?? 0} files`, "->", dir);
}
