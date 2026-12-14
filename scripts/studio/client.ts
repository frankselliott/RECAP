/** Helpers that act like a contributor's phone against the running app (test scripts only). */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as tus from "tus-js-client";

export const APP = process.env.APP_URL ?? "http://localhost:3000";

export async function api(token: string, path: string, init?: { method?: string; body?: unknown }) {
  const go = () => fetch(`${APP}/api/contributor/${token}${path}`, { method: init?.method ?? (init?.body ? "POST" : "GET"), headers: { "content-type": "application/json" }, body: init?.body ? JSON.stringify(init.body) : undefined });
  // A pooled keep-alive socket can be closed by the server while the (synchronous) worker runs; retry once.
  const r = await go().catch((e: { cause?: { code?: string } }) => (e.cause?.code ? go() : Promise.reject(e)));
  return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, any> };
}

export type Target = { mediaId: string; upload: { endpoint: string; signature: string; bucket: string; objectName: string; anonKey: string } };
export function tusOpts(t: Target, mime: string, extra: Partial<tus.UploadOptions> = {}): tus.UploadOptions {
  return {
    endpoint: t.upload.endpoint,
    headers: { "x-signature": t.upload.signature, apikey: t.upload.anonKey },
    metadata: { bucketName: t.upload.bucket, objectName: t.upload.objectName, contentType: mime, cacheControl: "3600" },
    chunkSize: 6 * 1024 * 1024,
    retryDelays: [0, 500, 1500],
    removeFingerprintOnSuccess: true,
    ...extra,
  };
}
export const uploadAll = (data: Buffer, opts: tus.UploadOptions) =>
  new Promise<string>((ok, bad) => {
    const u = new tus.Upload(data, { ...opts, onError: bad, onSuccess: () => ok(u.url!) });
    u.start();
  });
export async function register(token: string, name: string, size: number, mime: string, requirementIds: string[] = []) {
  const r = await api(token, "/uploads", { body: { name, size, mime, requirementIds } });
  assert.equal(r.status, 201, `register ${name}: ${JSON.stringify(r.body)}`);
  return r.body as unknown as Target;
}
export const complete = (token: string, mediaId: string) => api(token, `/uploads/${mediaId}/complete`, { method: "POST" });

/** Register, upload in full and confirm one file. */
export async function deliver(token: string, name: string, data: Buffer, requirementIds: string[] = []) {
  const t = await register(token, name, data.length, "video/mp4", requirementIds);
  await uploadAll(data, tusOpts(t, "video/mp4"));
  const c = await complete(token, t.mediaId);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  return t;
}

export const sha = (b: Buffer | Uint8Array) => createHash("sha256").update(b).digest("hex");
export async function stored(sb: SupabaseClient, path: string) {
  const d = await sb.storage.from("media").download(path);
  if (d.error) throw d.error;
  return Buffer.from(await d.data.arrayBuffer());
}
/** Drain the job queue once with the real worker (async, so idle HTTP sockets are cleaned up meanwhile). */
export async function worker(dir = ".worker-e2e") {
  const { stdout } = await promisify(execFile)("npx", ["tsx", "apps/worker/src/index.ts", "--once"], { env: { ...process.env, WORKER_DIR: resolve(dir) }, encoding: "utf8", timeout: 900_000, maxBuffer: 32 * 1024 * 1024 });
  return stdout.trim().split("\n").filter((l) => l.startsWith("[worker]"));
}
