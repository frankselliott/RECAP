/**
 * Step 2 of remaking a held demo story: swap its stand-in files for the drawn versions.
 * Reads <dir>/new/manifest.json: { "replace": [{ "mediaId": "<old id>", "file": "x.mp4", "note": "..." }], "drop": ["<old id>"] }
 * For each replacement: a new media row (same role, speaker, shots and description), the file stored
 * beside the others, the old row marked "replaced" (its file is kept), and a check job queued.
 * Dry run by default; pass "apply" to write.
 *
 *   node --env-file=.env.hosted.local --import tsx scripts/studio/remake/replace.ts <key> ~/Documents/recap-remake/<key> [apply]
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { objectStore } from "../../../packages/studio/src/storage.ts";
import { HELD } from "./held.ts";

const [key, dir, apply] = process.argv.slice(2);
const held = HELD.find((h) => h.key === key);
if (!held || !dir) throw new Error("usage: replace.ts <key> <dir> [apply]");
const manifest = JSON.parse(readFileSync(join(dir, "new", "manifest.json"), "utf8")) as { replace: Array<{ mediaId: string; file: string; note?: string }>; drop?: string[] };
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const st = objectStore(sb);
const { data: olds, error } = await sb.from("media").select("*, media_requirements(requirement_id)").eq("story_id", held.storyId).neq("status", "replaced");
if (error) throw error;
const byId = new Map((olds ?? []).map((m) => [m.id as string, m]));
for (const r of manifest.replace) if (!byId.has(r.mediaId)) throw new Error(`not a current file of this story: ${r.mediaId}`);
for (const d of manifest.drop ?? []) if (!byId.has(d)) throw new Error(`not a current file of this story: ${d}`);
const untouched = [...byId.keys()].filter((id) => !manifest.replace.some((r) => r.mediaId === id) && !(manifest.drop ?? []).includes(id));
console.log(`${key}: replace ${manifest.replace.length}, drop ${(manifest.drop ?? []).length}, keep ${untouched.length}`, untouched.map((id) => byId.get(id)!.original_name));

for (const r of manifest.replace) {
  const old = byId.get(r.mediaId)!;
  const path = join(dir, "new", r.file);
  const size = statSync(path).size;
  console.log(` ${old.original_name} (${old.role}) -> ${r.file}, ${(size / 1e6).toFixed(1)} MB${r.note ? ` · ${r.note}` : ""}`);
  if (apply !== "apply") continue;
  const { data: m, error: e1 } = await sb.from("media").insert({
    story_id: old.story_id, association_id: old.association_id, link_id: old.link_id, storage_path: `pending/${crypto.randomUUID()}`,
    original_name: r.file, size_bytes: size, mime: "video/mp4", role: old.role, comment: old.comment, uploaded_by: "editor-remake",
    description: old.description, speaker_name: old.speaker_name, speaker_role: old.speaker_role,
  }).select("id").single();
  if (e1 || !m) throw e1 ?? new Error("insert failed");
  const objectName = `${old.association_id}/${old.story_id}/${m.id}/${r.file.replace(/[^A-Za-z0-9._-]+/g, "_")}`;
  await st.put(objectName, new Uint8Array(readFileSync(path)), "video/mp4");
  await sb.from("media").update({ storage_path: objectName, status: "uploaded" }).eq("id", m.id).throwOnError();
  const links = (old.media_requirements as Array<{ requirement_id: string }> | null) ?? [];
  if (links.length) await sb.from("media_requirements").insert(links.map((l) => ({ media_id: m.id, requirement_id: l.requirement_id }))).throwOnError();
  await sb.from("media").update({ status: "replaced" }).eq("id", old.id).throwOnError();
  await sb.from("jobs").insert({ kind: "check-media", story_id: old.story_id, dedupe_key: `check-media:${m.id}`, payload: { mediaId: m.id } }).throwOnError();
}
if (apply === "apply") for (const d of manifest.drop ?? []) await sb.from("media").update({ status: "replaced" }).eq("id", d).throwOnError();
console.log(apply === "apply" ? "done: checks queued" : "dry run: nothing written");
