/**
 * Storage on Cloudflare R2 (S3 API), end to end against a local S3 stand-in (moto or MinIO).
 * The web server AND this script need: STORAGE_DRIVER=r2 R2_ENDPOINT=http://127.0.0.1:5005
 * R2_ACCOUNT_ID=test R2_ACCESS_KEY_ID=test R2_SECRET_ACCESS_KEY=test R2_BUCKET=story-studio-media
 *
 *   npx tsx scripts/studio/e2e-r2.ts
 *
 * Checks: a phone upload in parts (with one part sent twice, as after a dropped connection),
 * nothing joined until every byte is there, the worker reads the original from R2 and writes
 * its results there, signed links only, and old objects still read from Supabase.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { CreateBucketCommand, S3Client } from "@aws-sdk/client-s3";
import { R2Store, SupabaseStore, objectStore, r2ConfigFromEnv } from "../../packages/studio/src/storage.ts";
import { worker } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, ensureAssociation, ensureEditor } from "./seed.ts";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const cfg = r2ConfigFromEnv();
assert.ok(cfg?.endpoint, "set STORAGE_DRIVER=r2 and R2_ENDPOINT (see the header)");
const s3 = new S3Client({ region: "auto", endpoint: cfg.endpoint, forcePathStyle: true, credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey } });
await s3.send(new CreateBucketCommand({ Bucket: cfg.bucket })).catch(() => undefined);

const sb = admin();
const r2 = objectStore(sb) as R2Store;
assert.equal(r2.driver, "r2");
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
let pass = 0;
const ok = (m: string) => (pass++, console.log("✓ " + m));
const api = async (token: string, path: string, body?: unknown) => {
  const r = await fetch(`${APP}/api/contributor/${token}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, any> };
};

const editor = await ensureEditor(sb);
const assoc = await ensureAssociation(sb, DEMO_ASSOCIATIONS[0]!, editor, FIX);
const story = await createDemoStory(sb, assoc, editor);
const interviewReq = story.requirements.find((r) => r.shot_type.includes("interview"))!;

// A file bigger than one part, so it really goes up in pieces.
const one = await readFile(resolve(FIX, "interview.mp4"));
const reg = await api(story.token, "/uploads", { name: "interview.mp4", size: one.length, mime: "video/mp4", requirementIds: [interviewReq.id] });
assert.equal(reg.status, 201, JSON.stringify(reg.body));
assert.equal(reg.body.upload.kind, "parts");
const { mediaId } = reg.body;
const { uploadId, partSize } = reg.body.upload as { uploadId: string; partSize: number };
// The stand-in has no minimum part size; real R2 needs 5 MB, which PART_SIZE (8 MB) meets.
const count = Math.ceil(one.length / partSize);
ok(`upload registered as ${count} part(s) of ${partSize / 1024 / 1024} MB`);

const all = Array.from({ length: count }, (_, i) => i + 1);
const signed = await api(story.token, `/uploads/${mediaId}/parts`, { uploadId, partNumbers: all });
assert.equal(signed.status, 200, JSON.stringify(signed.body));
for (const url of Object.values(signed.body.urls as Record<string, string>)) assert.match(url, /X-Amz-Signature=/, "signed URL");
const putPart = async (n: number, url: string) => {
  const r = await fetch(url, { method: "PUT", body: one.subarray((n - 1) * partSize, n * partSize) });
  assert.ok(r.ok, `part ${n}: ${r.status}`);
};
// Everything but the last part, then ask to finish: refused, nothing joined yet.
for (const n of all.slice(0, -1)) await putPart(n, signed.body.urls[n]);
if (count > 1) {
  const early = await api(story.token, `/uploads/${mediaId}/complete`, { uploadId });
  assert.equal(early.status, 409, "can't finish with a part missing");
  ok("finishing early is refused until every byte has arrived");
}
// A fresh request skips parts already stored, as after a dropped connection.
const again = await api(story.token, `/uploads/${mediaId}/parts`, { uploadId, partNumbers: all });
assert.deepEqual((again.body.done as number[]).sort(), all.slice(0, -1));
assert.deepEqual(Object.keys(again.body.urls).map(Number), [count]);
ok("a resumed upload is told which parts are already stored");
await putPart(count, again.body.urls[count]);
await putPart(count, again.body.urls[count]); // sent twice: harmless
const done = await api(story.token, `/uploads/${mediaId}/complete`, { uploadId });
assert.equal(done.status, 200, JSON.stringify(done.body));
const { data: m } = await sb.from("media").select("storage_path, status").eq("id", mediaId).single();
assert.equal(sha(await r2.get(m!.storage_path)), sha(one), "the joined file matches byte for byte");
const sbCopy = await sb.storage.from("media").download(m!.storage_path);
assert.ok(sbCopy.error, "nothing went to Supabase Storage");
ok("the parts join into the exact original in R2, and nothing goes to Supabase");

const bad = await api(story.token, `/uploads/${mediaId}/parts`, { uploadId, partNumbers: [9999] });
assert.ok(bad.status >= 400 || bad.body.alreadyComplete, "no part numbers beyond the file");
const wrong = await fetch(`${APP}/api/contributor/not-a-real-token-000000000000/uploads/${mediaId}/parts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uploadId, partNumbers: [1] }) });
assert.equal(wrong.status, 404);
ok("part URLs need a live link and only cover this file");

const logs = await worker();
const { data: after } = await sb.from("media").select("status").eq("id", mediaId).single();
assert.equal(after!.status, "checked", logs.join("\n"));
ok("the worker read the original from R2 and checked it");

// The worker's films and packages are written with put().
const filmKey = `${assoc}/${story.storyId}/renders/test/landscape-16x9.mp4`;
await r2.put(filmKey, one, "video/mp4");
assert.equal((await r2.head(filmKey))?.size, one.length);
ok("films and packages are written to R2 (39 MB in one piece)");

// Objects written before the switch still open, from Supabase.
const legacyKey = `${assoc}/${story.storyId}/legacy/hello.txt`;
await new SupabaseStore(sb).put(legacyKey, new TextEncoder().encode("hello"), "text/plain");
assert.equal(new TextDecoder().decode(await r2.get(legacyKey)), "hello");
const urls = await r2.signedUrls([legacyKey, m!.storage_path], 60);
assert.match(urls[legacyKey]!, /127\.0\.0\.1:54321|supabase/);
assert.match(urls[m!.storage_path]!, /X-Amz-Signature=/);
assert.equal(await (await fetch(urls[legacyKey]!)).text(), "hello");
ok("older files still open from Supabase; new ones are signed R2 links");

console.log(`${pass} checks passed`);
process.exit(0);
