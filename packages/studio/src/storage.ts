/**
 * Private object storage for footage, films and packages.
 *
 * Two drivers, chosen by STORAGE_DRIVER:
 * - "supabase" (default): the private "media" bucket in Supabase Storage. The Free plan refuses any
 *   object over 50 MB.
 * - "r2": a private Cloudflare R2 bucket over its S3 API. No per-object cap that matters here.
 *   Reads fall back to Supabase for objects written before the switch, so older stories keep working.
 *
 * Nothing is ever public: browsers only get short-lived signed URLs, made on the server.
 * Server only. The R2 secret must never reach a browser.
 */
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "media";

export interface StoredObject {
  size: number;
}

export interface ObjectStore {
  readonly driver: "supabase" | "r2";
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  head(key: string): Promise<StoredObject | null>;
  /** Signed GET URLs, valid for `seconds`. Keys that can't be signed are left out. */
  signedUrls(keys: string[], seconds: number): Promise<Record<string, string>>;
}

/** R2 only: resumable uploads straight from a phone, in parts, each part a signed PUT. */
export interface MultipartStore {
  start(key: string, contentType: string): Promise<string>;
  signParts(key: string, uploadId: string, partNumbers: number[], seconds: number): Promise<Record<number, string>>;
  listParts(key: string, uploadId: string): Promise<Array<{ partNumber: number; etag: string; size: number }>>;
  complete(key: string, uploadId: string): Promise<StoredObject>;
  abort(key: string, uploadId: string): Promise<void>;
}

/** Part size for phone uploads: big enough to stay under S3's 10,000-part limit up to 80 GB. */
export const PART_SIZE = 8 * 1024 * 1024;

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Tests only: an S3-compatible endpoint other than Cloudflare's. */
  endpoint?: string;
}

export function r2ConfigFromEnv(env: Record<string, string | undefined> = process.env): R2Config | null {
  if ((env.STORAGE_DRIVER ?? "supabase") !== "r2") return null;
  const cfg = { accountId: env.R2_ACCOUNT_ID ?? "", accessKeyId: env.R2_ACCESS_KEY_ID ?? "", secretAccessKey: env.R2_SECRET_ACCESS_KEY ?? "", bucket: env.R2_BUCKET ?? "" };
  const missing = Object.entries({ R2_ACCOUNT_ID: cfg.accountId, R2_ACCESS_KEY_ID: cfg.accessKeyId, R2_SECRET_ACCESS_KEY: cfg.secretAccessKey, R2_BUCKET: cfg.bucket }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`STORAGE_DRIVER=r2 needs ${missing.join(", ")}`);
  if (env.R2_ENDPOINT) return { ...cfg, endpoint: env.R2_ENDPOINT };
  if (!/^[0-9a-f]{32}$/i.test(cfg.accountId)) throw new Error("R2_ACCOUNT_ID should be the 32-character account id from the Cloudflare dashboard");
  return cfg;
}

export class SupabaseStore implements ObjectStore {
  readonly driver = "supabase" as const;
  constructor(private readonly sb: SupabaseClient) {}
  async put(key: string, body: Uint8Array, contentType: string) {
    const { error } = await this.sb.storage.from(BUCKET).upload(key, body, { upsert: true, contentType });
    if (error) throw new Error(`upload ${key}: ${error.message}`);
  }
  async get(key: string) {
    const { data, error } = await this.sb.storage.from(BUCKET).download(key);
    if (error || !data) throw new Error(`download ${key}: ${error?.message ?? "not found"}`);
    return new Uint8Array(await data.arrayBuffer());
  }
  async head(key: string) {
    const dir = key.split("/").slice(0, -1).join("/");
    const name = key.split("/").pop()!;
    const { data } = await this.sb.storage.from(BUCKET).list(dir, { search: name });
    const obj = data?.find((o) => o.name === name);
    if (!obj) return null;
    return { size: Number((obj.metadata as { size?: number } | null)?.size ?? 0) };
  }
  async signedUrls(keys: string[], seconds: number) {
    if (!keys.length) return {};
    const { data } = await this.sb.storage.from(BUCKET).createSignedUrls(keys, seconds);
    const out: Record<string, string> = {};
    for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
    return out;
  }
}

export class R2Store implements ObjectStore, MultipartStore {
  readonly driver = "r2" as const;
  private readonly s3: S3Client;
  private readonly bucket: string;
  constructor(cfg: R2Config, private readonly legacy?: SupabaseStore) {
    this.bucket = cfg.bucket;
    this.s3 = new S3Client({
      region: "auto",
      endpoint: cfg.endpoint ?? `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      forcePathStyle: !!cfg.endpoint,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
      // R2 doesn't support the newer default checksums on presigned PUTs.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  async put(key: string, body: Uint8Array, contentType: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }
  async get(key: string) {
    try {
      const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return await r.Body!.transformToByteArray();
    } catch (e) {
      if (this.legacy && isNotFound(e)) return this.legacy.get(key);
      throw e;
    }
  }
  async head(key: string) {
    try {
      const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: Number(r.ContentLength ?? 0) };
    } catch (e) {
      if (!isNotFound(e)) throw e;
      return this.legacy ? this.legacy.head(key) : null;
    }
  }
  async signedUrls(keys: string[], seconds: number) {
    const out: Record<string, string> = {};
    const missing: string[] = [];
    await Promise.all(
      keys.map(async (key) => {
        if (this.legacy && !(await this.headR2(key))) return void missing.push(key);
        out[key] = await getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: seconds });
      }),
    );
    return missing.length && this.legacy ? { ...(await this.legacy.signedUrls(missing, seconds)), ...out } : out;
  }
  private async headR2(key: string) {
    try {
      await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (e) {
      if (isNotFound(e)) return false;
      throw e;
    }
  }
  async start(key: string, contentType: string) {
    const r = await this.s3.send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: contentType || "application/octet-stream" }));
    if (!r.UploadId) throw new Error("R2 did not start the upload");
    return r.UploadId;
  }
  async signParts(key: string, uploadId: string, partNumbers: number[], seconds: number) {
    const out: Record<number, string> = {};
    for (const n of partNumbers) out[n] = await getSignedUrl(this.s3, new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumber: n }), { expiresIn: seconds });
    return out;
  }
  async listParts(key: string, uploadId: string) {
    const parts: Array<{ partNumber: number; etag: string; size: number }> = [];
    let marker: string | undefined;
    for (;;) {
      const r = await this.s3.send(new ListPartsCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
      for (const p of r.Parts ?? []) if (p.PartNumber && p.ETag) parts.push({ partNumber: p.PartNumber, etag: p.ETag, size: Number(p.Size ?? 0) });
      if (!r.IsTruncated) break;
      marker = r.NextPartNumberMarker;
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }
  async complete(key: string, uploadId: string) {
    const parts = await this.listParts(key, uploadId);
    if (!parts.length) throw new Error("No parts uploaded");
    await this.s3.send(new CompleteMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) } }));
    return { size: parts.reduce((t, p) => t + p.size, 0) };
  }
  async abort(key: string, uploadId: string) {
    await this.s3.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }));
  }
}

function isNotFound(e: unknown) {
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
  return err?.name === "NotFound" || err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404;
}

/** The store for this process: R2 when STORAGE_DRIVER=r2 (reading old objects from Supabase), else Supabase. */
export function objectStore(sb: SupabaseClient, env: Record<string, string | undefined> = process.env): ObjectStore & Partial<MultipartStore> {
  const r2 = r2ConfigFromEnv(env);
  return r2 ? new R2Store(r2, new SupabaseStore(sb)) : new SupabaseStore(sb);
}

export const isMultipart = (s: ObjectStore & Partial<MultipartStore>): s is ObjectStore & MultipartStore => s.driver === "r2";
