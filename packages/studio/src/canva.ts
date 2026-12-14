/**
 * Server-side Canva connection for Story Studio.
 *
 * - Credentials come only from server environment variables
 *   (CANVA_CLIENT_ID, CANVA_CLIENT_SECRET, CANVA_TOKEN_KEY). Nothing here is
 *   ever sent to the browser.
 * - OAuth tokens are sealed with AES-256-GCM before they are stored, in a
 *   table no user role can read.
 * - Contributors never see Canva. When Canva is not configured or not
 *   connected, callers get a plain reason and the FFmpeg outputs stand alone.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CanvaAuth, CanvaClient, DEFAULT_CANVA_REGISTRY, type CanvaRegistry, type CanvaTokens, type TokenStore } from "@studio/engine";

export interface CanvaEnv {
  clientId?: string;
  clientSecret?: string;
  tokenKey?: string;
  apiBase?: string;
}
export const canvaEnv = (e: NodeJS.ProcessEnv = process.env): CanvaEnv => ({
  clientId: e.CANVA_CLIENT_ID,
  clientSecret: e.CANVA_CLIENT_SECRET,
  tokenKey: e.CANVA_TOKEN_KEY,
  apiBase: e.CANVA_API_BASE,
});

function key(secret: string): Buffer {
  const raw = Buffer.from(secret, "base64");
  if (raw.length !== 32) throw new Error("CANVA_TOKEN_KEY must be 32 random bytes, base64 encoded (openssl rand -base64 32).");
  return raw;
}

export function seal(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function unseal(sealed: string, secret: string): string {
  const [v, iv, tag, body] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Unrecognised sealed value.");
  const d = createDecipheriv("aes-256-gcm", key(secret), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
}

/** Token store backed by the canva_connections table (service role only). */
export class SupabaseCanvaTokenStore implements TokenStore {
  constructor(private readonly sb: SupabaseClient, private readonly secret: string, private readonly connectedBy?: string, private readonly id = "default") {}
  async load(): Promise<CanvaTokens | undefined> {
    const { data } = await this.sb.from("canva_connections").select("sealed_tokens").eq("id", this.id).maybeSingle();
    return data ? (JSON.parse(unseal(data.sealed_tokens, this.secret)) as CanvaTokens) : undefined;
  }
  async save(t: CanvaTokens): Promise<void> {
    const row: Record<string, unknown> = { id: this.id, sealed_tokens: seal(JSON.stringify(t), this.secret), last_ok_at: new Date().toISOString(), last_error: null };
    if (this.connectedBy) Object.assign(row, { connected_by: this.connectedBy, connected_at: new Date().toISOString() });
    const { error } = await this.sb.from("canva_connections").upsert(row);
    if (error) throw new Error(`Could not save the Canva connection: ${error.message}`);
  }
}

export type CanvaAvailability =
  | { ok: true; auth: CanvaAuth; client: CanvaClient; registry: CanvaRegistry }
  | { ok: false; reason: string; state: "not-configured" | "not-connected" };

export function missingCanvaConfig(env: CanvaEnv): string[] {
  return [!env.clientId && "CANVA_CLIENT_ID", !env.clientSecret && "CANVA_CLIENT_SECRET", !env.tokenKey && "CANVA_TOKEN_KEY"].filter((x): x is string => !!x);
}

export function canvaAuth(sb: SupabaseClient, env: CanvaEnv, connectedBy?: string): CanvaAuth {
  return new CanvaAuth({ clientId: env.clientId!, clientSecret: env.clientSecret!, store: new SupabaseCanvaTokenStore(sb, env.tokenKey!, connectedBy), ...(env.apiBase ? { baseUrl: env.apiBase } : {}) });
}

/** A ready Canva client, or a plain reason why Canva is not available (the FFmpeg path carries on). */
export async function canvaFromEnv(sb: SupabaseClient, env = canvaEnv(), registry = DEFAULT_CANVA_REGISTRY): Promise<CanvaAvailability> {
  const missing = missingCanvaConfig(env);
  if (missing.length) return { ok: false, state: "not-configured", reason: `Canva is not configured on the server (missing ${missing.join(", ")}).` };
  const { data } = await sb.from("canva_connections").select("id").eq("id", "default").maybeSingle();
  if (!data) return { ok: false, state: "not-connected", reason: "Canva is configured but no Canva account has been connected yet." };
  const auth = canvaAuth(sb, env);
  const client = new CanvaClient({ token: () => auth.accessToken(), protectedIds: new Set(registry.protected), ...(env.apiBase ? { baseUrl: env.apiBase } : {}) });
  return { ok: true, auth, client, registry };
}

export interface CanvaStatus {
  state: "not-configured" | "not-connected" | "connected" | "error";
  detail: string;
  connectedAt?: string;
  lastOkAt?: string;
}

/** Connection status for the settings page. Checks the token without exposing it. */
export async function canvaStatus(sb: SupabaseClient, env = canvaEnv()): Promise<CanvaStatus> {
  const missing = missingCanvaConfig(env);
  if (missing.length) return { state: "not-configured", detail: `Server settings missing: ${missing.join(", ")}.` };
  const { data } = await sb.from("canva_connections").select("connected_at, last_ok_at, last_error").eq("id", "default").maybeSingle();
  if (!data) return { state: "not-connected", detail: "No Canva account connected." };
  try {
    await canvaAuth(sb, env).accessToken();
    return { state: "connected", detail: "Connected.", connectedAt: data.connected_at, ...(data.last_ok_at ? { lastOkAt: data.last_ok_at } : {}) };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await sb.from("canva_connections").update({ last_error: msg.slice(0, 300) }).eq("id", "default");
    return { state: "error", detail: msg, connectedAt: data.connected_at };
  }
}

export const hashState = (s: string) => createHash("sha256").update(s).digest("hex");
