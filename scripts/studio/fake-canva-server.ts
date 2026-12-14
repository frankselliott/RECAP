/**
 * A local HTTP stand-in for the Canva Connect endpoints Story Studio calls, for the
 * SIMULATED end-to-end test. It follows the documented request/response shapes and
 * serves real PNG pages exported from the Canva Test account on 2026-12-14
 * (packages/engine/test/fixtures/canva). Passing against it shows the app's wiring;
 * it is not evidence that a real Canva account works.
 */
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const FIX = resolve(import.meta.dirname, "../../packages/engine/test/fixtures/canva");
const TEXT = ["impact_source_period", "impact_heading", "story_location", "quote_text", "association_website", "opportunity_headline", "opportunity_action", "story_headline", "speaker_name", "speaker_attribution", "impact_description", "impact_value"];
const IMAGE = ["partner_photo", "story_photo", "speaker_photo", "project_photo"];
const VARIANT_FILES: Record<string, string> = { DAHdr5FgZrg: "coastal", "DAHdr-atytE": "regional" };

export interface FakeCanva {
  url: string;
  log: Array<{ method: string; path: string; body?: unknown }>;
  /** Serve the real overflow export for page 2 (long quote) while true. */
  overflow: boolean;
  close(): Promise<void>;
}

export async function startFakeCanva(port = 8787): Promise<FakeCanva> {
  const jobs = new Map<string, object>();
  const designs = new Map<string, string>();
  let n = 0;
  const state: FakeCanva = { url: `http://127.0.0.1:${port}/rest/v1`, log: [], overflow: false, close: async () => {} };
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const url = new URL(req.url!, `http://127.0.0.1:${port}`);
    const p = url.pathname.replace("/rest/v1", "");
    let body: unknown;
    if ((req.headers["content-type"] ?? "").includes("json")) body = JSON.parse(raw.toString() || "{}");
    else if (raw.length) body = `<${raw.length} bytes>`;
    state.log.push({ method: req.method!, path: p, body });
    const json = (status: number, b: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(b));
    };
    const start = (done: object) => {
      const id = `job-${++n}`;
      jobs.set(id, done);
      return json(200, { job: { id, status: "in_progress" } });
    };
    let m: RegExpExecArray | null;
    if ((m = /^\/files\/([^/]+)\/page-(\d+)\.png$/.exec(p))) {
      const variant = VARIANT_FILES[designs.get(m[1]!) ?? ""] ?? "coastal";
      const file = state.overflow && m[2] === "2" ? "overflow-p2.png" : `${variant}-p${m[2]}.png`;
      res.writeHead(200, { "content-type": "image/png" });
      return res.end(await readFile(resolve(FIX, file)));
    }
    if (p === "/oauth/token") return json(200, { access_token: `fake-access-${++n}`, refresh_token: `fake-refresh-${n}`, expires_in: 14400 });
    if (!req.headers.authorization?.startsWith("Bearer ")) return json(401, { code: "invalid_access_token", message: "missing token" });
    if ((m = /^\/designs\/([^/]+)\/dataset$/.exec(p))) {
      if (!VARIANT_FILES[m[1]!]) return json(404, { code: "not_found", message: "design not found" });
      return json(200, { dataset: Object.fromEntries([...TEXT.map((k) => [k, { type: "text" }]), ...IMAGE.map((k) => [k, { type: "image" }])]) });
    }
    if (p === "/asset-uploads" && req.method === "POST") return start({ status: "success", asset: { id: `MAfake${n + 1}`, type: "image", name: "frame" } });
    if (p === "/autofills" && req.method === "POST") {
      const b = body as { type?: string; design_id?: string };
      if (b.type === "update_design") return json(400, { code: "not_allowed", message: "the fake refuses in-place updates" });
      const id = `DFAKE${String(n + 1).padStart(6, "0")}`;
      designs.set(id, b.design_id ?? "");
      return start({ status: "success", result: { type: "create_design", design: { id, url: `https://www.canva.com/design/${id}/edit`, thumbnail: { url: `${state.url}/files/${id}/page-1.png` } } } });
    }
    if (p === "/exports" && req.method === "POST") {
      const b = body as { design_id: string; format: { pages?: number[] } };
      return start({ status: "success", urls: (b.format.pages ?? [1, 2, 3, 4]).map((pg) => `${state.url}/files/${b.design_id}/page-${pg}.png`) });
    }
    if ((m = /^\/(asset-uploads|autofills|exports)\/(.+)$/.exec(p))) {
      const done = jobs.get(m[2]!);
      return done ? json(200, { job: { id: m[2], ...done } }) : json(404, { code: "not_found", message: "no job" });
    }
    return json(404, { code: "not_found", message: p });
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  state.close = () => new Promise((r) => server.close(() => r()));
  return state;
}
