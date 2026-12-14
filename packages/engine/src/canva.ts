import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";

/**
 * Canva Connect REST adapter (https://api.canva.com/rest/v1).
 *
 * Kept separate from the media engine so the integration can be completed or
 * replaced without touching editing or rendering. Verified against the
 * official docs on 2026-12-14 (see docs/CANVA.md):
 *  - OAuth 2.0 authorization code + PKCE (S256), Basic client auth on the
 *    token endpoint, single-use refresh tokens; or client credentials for
 *    service apps.
 *  - Autofill needs Canva Pro/Teams/Enterprise (user-authorised apps) and the
 *    scopes design:content:write, design:meta:read, brandtemplate:meta:read,
 *    brandtemplate:content:read, asset:write (asset:read).
 *  - Brand template datasets expose text/image/chart fields; an image field
 *    accepts an uploaded VIDEO asset ({"type":"video","asset_id":...}).
 *  - Asset uploads, autofills and exports are asynchronous jobs polled to
 *    success/failed. Export URLs expire after 24 hours.
 *
 * Nothing here pretends to succeed: every job either returns a real Canva
 * result or throws a CanvaError the caller must handle (normally by falling
 * back to the FFmpeg render and disclosing that).
 */

export const CANVA_API = "https://api.canva.com/rest/v1";
export const CANVA_AUTHORIZE = "https://www.canva.com/api/oauth/authorize";
export const CANVA_SCOPES = [
  "design:content:read",
  "design:content:write",
  "design:meta:read",
  "brandtemplate:meta:read",
  "brandtemplate:content:read",
  "asset:read",
  "asset:write",
];

export class CanvaError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status?: number,
  ) {
    super(message);
  }
}

type FetchLike = typeof fetch;

// ------------------------------------------------------------------ auth

export interface CanvaTokens {
  accessToken: string;
  refreshToken?: string;
  /** epoch ms */
  expiresAt: number;
}

/** Where tokens live (database row per association in the app). Refresh tokens are single use, so saving is mandatory. */
export interface TokenStore {
  load(): Promise<CanvaTokens | undefined>;
  save(t: CanvaTokens): Promise<void>;
}

export class MemoryTokenStore implements TokenStore {
  constructor(private t?: CanvaTokens) {}
  async load() {
    return this.t;
  }
  async save(t: CanvaTokens) {
    this.t = t;
  }
}

export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(64).toString("base64url").slice(0, 96);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function authorizeUrl(p: { clientId: string; redirectUri: string; challenge: string; state: string; scopes?: string[] }): string {
  const u = new URL(CANVA_AUTHORIZE);
  u.searchParams.set("code_challenge", p.challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("scope", (p.scopes ?? CANVA_SCOPES).join(" "));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", p.clientId);
  u.searchParams.set("state", p.state);
  u.searchParams.set("redirect_uri", p.redirectUri);
  return u.toString();
}

const TokenResponse = z.object({ access_token: z.string(), refresh_token: z.string().optional(), expires_in: z.number() }).passthrough();

export class CanvaAuth {
  constructor(
    private readonly cfg: { clientId: string; clientSecret: string; store: TokenStore; fetch?: FetchLike; baseUrl?: string; now?: () => number },
  ) {}

  private async tokenRequest(body: Record<string, string>): Promise<CanvaTokens> {
    const basic = Buffer.from(`${this.cfg.clientId}:${this.cfg.clientSecret}`).toString("base64");
    const res = await (this.cfg.fetch ?? fetch)(`${this.cfg.baseUrl ?? CANVA_API}/oauth/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new CanvaError(`Canva sign-in failed (${res.status}). The connection may need to be re-authorised.`, "auth_failed", res.status);
    const t = TokenResponse.parse(await res.json());
    const now = (this.cfg.now ?? Date.now)();
    const tokens: CanvaTokens = { accessToken: t.access_token, expiresAt: now + t.expires_in * 1000, ...(t.refresh_token ? { refreshToken: t.refresh_token } : {}) };
    await this.cfg.store.save(tokens);
    return tokens;
  }

  exchangeCode(code: string, verifier: string, redirectUri: string) {
    return this.tokenRequest({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri });
  }

  clientCredentials() {
    return this.tokenRequest({ grant_type: "client_credentials" });
  }

  /** A valid access token, refreshing (single-use refresh token) when within 60 s of expiry. */
  async accessToken(): Promise<string> {
    const t = await this.cfg.store.load();
    const now = (this.cfg.now ?? Date.now)();
    if (t && t.expiresAt - 60_000 > now) return t.accessToken;
    if (t?.refreshToken) return (await this.tokenRequest({ grant_type: "refresh_token", refresh_token: t.refreshToken })).accessToken;
    throw new CanvaError("Canva is not connected for this association.", "not_connected");
  }
}

// ------------------------------------------------------------------ client

const Job = z
  .object({
    id: z.string(),
    status: z.enum(["in_progress", "success", "failed"]),
    error: z.object({ code: z.string(), message: z.string() }).passthrough().optional(),
  })
  .passthrough();

export const DatasetSchema = z.object({
  dataset: z.record(z.string(), z.object({ type: z.enum(["text", "image", "chart", "sheet"]) }).passthrough()),
});
export type CanvaDataset = z.infer<typeof DatasetSchema>["dataset"];

export type AutofillValue = { type: "text"; text: string } | { type: "image"; asset_id: string } | { type: "video"; asset_id: string };

export interface CanvaDesign {
  id: string;
  editUrl: string;
  thumbnailUrl?: string;
}

export interface ClientOptions {
  token: () => Promise<string>;
  fetch?: FetchLike;
  baseUrl?: string;
  pollIntervalMs?: number;
  jobTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Master designs and templates that must never be written to (from the component registry). */
  protectedIds?: ReadonlySet<string>;
}

export class CanvaClient {
  private readonly f: FetchLike;
  private readonly base: string;
  private readonly sleep: (ms: number) => Promise<void>;
  constructor(private readonly o: ClientOptions) {
    this.f = o.fetch ?? fetch;
    this.base = o.baseUrl ?? CANVA_API;
    this.sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** One request with bounded retries on 429/5xx (honouring Retry-After). */
  private async call(path: string, init: RequestInit = {}, attempt = 0): Promise<unknown> {
    const res = await this.f(`${this.base}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${await this.o.token()}`, ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(120_000),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const ra = Number(res.headers.get("retry-after"));
      await this.sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1000 * 2 ** attempt);
      return this.call(path, init, attempt + 1);
    }
    if (!res.ok) {
      let code = `http_${res.status}`;
      let message = `Canva request failed (${res.status}).`;
      try {
        const j = (await res.json()) as { code?: string; message?: string };
        if (j.code) code = j.code;
        if (j.message) message = `Canva: ${j.message}`;
      } catch {
        /* non-JSON error body */
      }
      throw new CanvaError(message, code, res.status);
    }
    return res.json();
  }

  private async poll(path: string): Promise<z.infer<typeof Job>> {
    const deadline = Date.now() + (this.o.jobTimeoutMs ?? 10 * 60_000);
    for (let i = 0; ; i++) {
      const { job } = z.object({ job: Job }).parse(await this.call(path));
      if (job.status === "success") return job;
      if (job.status === "failed") throw new CanvaError(`Canva job failed: ${job.error?.message ?? "no reason given"}`, job.error?.code ?? "job_failed");
      if (Date.now() > deadline) throw new CanvaError("Canva job did not finish in time.", "job_timeout");
      await this.sleep(Math.min(this.o.pollIntervalMs ?? 1500, 500 * 2 ** i));
    }
  }

  async getBrandTemplateDataset(brandTemplateId: string): Promise<CanvaDataset> {
    return DatasetSchema.parse(await this.call(`/brand-templates/${encodeURIComponent(brandTemplateId)}/dataset`)).dataset;
  }

  async uploadAsset(path: string, name: string): Promise<{ id: string; type: string }> {
    const safeName = name.slice(0, 50) || "asset";
    const started = z.object({ job: Job }).parse(
      await this.call("/asset-uploads", {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "Asset-Upload-Metadata": JSON.stringify({ name_base64: Buffer.from(safeName).toString("base64") }) },
        body: await readFile(path),
      }),
    );
    const job = started.job.status === "success" ? started.job : await this.poll(`/asset-uploads/${encodeURIComponent(started.job.id)}`);
    const asset = z.object({ id: z.string(), type: z.string() }).passthrough().parse((job as { asset?: unknown }).asset);
    return { id: asset.id, type: asset.type };
  }

  async getDesignDataset(designId: string): Promise<CanvaDataset> {
    return DatasetSchema.parse(await this.call(`/designs/${encodeURIComponent(designId)}/dataset`)).dataset;
  }

  /**
   * Autofill job. A string source is a brand template. `{ designId }` creates a NEW design from an
   * existing design (Canva's `create_from_design`), leaving the source untouched. Story Studio never
   * uses `update_design` (in-place overwrite), and refuses any source listed as protected.
   */
  async autofill(source: string | { brandTemplateId: string } | { designId: string }, data: Record<string, AutofillValue>, title?: string): Promise<CanvaDesign> {
    const src = typeof source === "string" ? { brandTemplateId: source } : source;
    const body =
      "designId" in src
        ? { type: "create_from_design", design_id: src.designId }
        : { type: "create_from_brand_template", brand_template_id: src.brandTemplateId };
    const started = z.object({ job: Job }).parse(
      await this.call("/autofills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, ...(title ? { title: title.slice(0, 255) } : {}), data }),
      }),
    );
    const job = await this.poll(`/autofills/${encodeURIComponent(started.job.id)}`);
    const design = z
      .object({ result: z.object({ design: z.object({ id: z.string().optional(), url: z.string(), thumbnail: z.object({ url: z.string() }).partial().optional() }).passthrough() }).passthrough() })
      .parse(job).result.design;
    const id = design.id ?? /\/design\/([^/]+)\//.exec(design.url)?.[1];
    if (!id) throw new CanvaError("Canva returned a design without an identifier.", "bad_response");
    if (this.o.protectedIds?.has(id)) throw new CanvaError("Canva returned a protected master as the generated design; refusing to use it.", "protected_design");
    return { id, editUrl: design.url, ...(design.thumbnail?.url ? { thumbnailUrl: design.thumbnail.url } : {}) };
  }

  async export(designId: string, format: { type: "mp4"; quality: string } | { type: "png"; width?: number; height?: number; pages?: number[] }): Promise<string[]> {
    const started = z.object({ job: Job }).parse(
      await this.call("/exports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ design_id: designId, format }) }),
    );
    const job = await this.poll(`/exports/${encodeURIComponent(started.job.id)}`);
    return z.object({ urls: z.array(z.string()).min(1) }).passthrough().parse(job).urls;
  }

  /** Download an export (URLs are pre-signed and expire after 24 h; no bearer token is sent). */
  async download(url: string, dest: string): Promise<void> {
    const res = await this.f(url, { signal: AbortSignal.timeout(10 * 60_000) });
    if (!res.ok) throw new CanvaError(`Downloading the Canva export failed (${res.status}).`, "download_failed", res.status);
    await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  }
}

// ------------------------------------------------------------------ template mapping

/** Semantic fields Story Studio can fill. Each association maps them to its own template's field names. */
export const SEMANTIC_FIELDS = {
  film: ["image"],
  thumbnailImage: ["image"],
  title: ["text"],
  speakerName: ["text"],
  speakerRole: ["text"],
  callToAction: ["text"],
  associationName: ["text"],
  disclosure: ["text"],
} as const;
export type SemanticField = keyof typeof SEMANTIC_FIELDS;

/**
 * Check an association's field mapping against the template's live dataset
 * before spending any uploads. Returns plain-language problems; empty means usable.
 */
export function checkMapping(mapping: Record<string, string>, dataset: CanvaDataset, required: SemanticField[]): string[] {
  const problems: string[] = [];
  for (const f of required) if (!mapping[f]) problems.push(`The template mapping has no field for "${f}".`);
  for (const [semantic, field] of Object.entries(mapping)) {
    const allowed = SEMANTIC_FIELDS[semantic as SemanticField];
    if (!allowed) {
      problems.push(`"${semantic}" is not a field Story Studio fills.`);
      continue;
    }
    const d = dataset[field];
    if (!d) problems.push(`The template has no field called "${field}" (mapped from ${semantic}).`);
    else if (!(allowed as readonly string[]).includes(d.type)) problems.push(`Template field "${field}" is ${d.type}, but ${semantic} needs ${allowed.join(" or ")}.`);
  }
  return problems;
}
