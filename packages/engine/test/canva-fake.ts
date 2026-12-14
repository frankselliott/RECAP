/**
 * In-process fake of the Canva Connect REST endpoints Story Studio uses, built
 * from the documented request/response shapes. It is a TEST DOUBLE: passing
 * tests against it prove our client follows the documented contract, not that
 * a real Canva account, template or export works.
 */
export interface FakeCanvaOptions {
  dataset?: Record<string, { type: "text" | "image" | "chart" }>;
  /** Bytes served as the export download. */
  exportBytes?: () => Promise<Uint8Array>;
  exportError?: { code: string; message: string };
  rateLimitFirst?: boolean;
  pollsBeforeSuccess?: number;
}

export function fakeCanva(o: FakeCanvaOptions = {}) {
  const log: Array<{ method: string; path: string; headers: Record<string, string>; body?: unknown }> = [];
  const jobs = new Map<string, { polls: number; done: object }>();
  let n = 0;
  let limited = false;
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const startJob = (done: object) => {
    const id = `job-${++n}`;
    jobs.set(id, { polls: 0, done });
    return json(200, { job: { id, status: "in_progress" } });
  };
  const pollJob = (id: string) => {
    const j = jobs.get(id);
    if (!j) return json(404, { code: "not_found", message: "no such job" });
    j.polls++;
    if (j.polls <= (o.pollsBeforeSuccess ?? 1)) return json(200, { job: { id, status: "in_progress" } });
    return json(200, { job: { id, ...j.done } });
  };

  const f = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const headers = Object.fromEntries(new Headers(init.headers).entries());
    const method = init.method ?? "GET";
    let body: unknown;
    if (typeof init.body === "string") body = headers["content-type"]?.includes("json") ? JSON.parse(init.body) : init.body;
    else if (init.body) body = `<${(init.body as Uint8Array).byteLength} bytes>`;
    log.push({ method, path: url.pathname, headers, body });

    if (url.hostname === "export.example") return new Response(Buffer.from(o.exportBytes ? await o.exportBytes() : new Uint8Array([0])), { status: 200 });
    if (o.rateLimitFirst && !limited) {
      limited = true;
      return json(429, { code: "too_many_requests", message: "slow down" }, { "retry-after": "1" });
    }
    if (!headers.authorization?.startsWith("Bearer ") && url.pathname !== "/rest/v1/oauth/token") return json(401, { code: "invalid_access_token", message: "no token" });
    const p = url.pathname.replace("/rest/v1", "");
    let m: RegExpExecArray | null;
    if ((m = /^\/brand-templates\/([^/]+)\/dataset$/.exec(p))) return json(200, { dataset: o.dataset ?? {} });
    if ((m = /^\/designs\/([^/]+)\/dataset$/.exec(p))) return json(200, { dataset: o.dataset ?? {} });
    if (p === "/asset-uploads" && method === "POST") {
      const name = Buffer.from(JSON.parse(headers["asset-upload-metadata"]!).name_base64, "base64").toString();
      return startJob({ status: "success", asset: { id: `asset-${n + 1}`, type: name.includes("frame") ? "image" : "video", name } });
    }
    if ((m = /^\/asset-uploads\/(.+)$/.exec(p))) return pollJob(m[1]!);
    if (p === "/autofills" && method === "POST") return startJob({ status: "success", result: { type: "create_design", design: { id: `DESIGN${n + 1}`, url: `https://www.canva.com/design/DESIGN${n + 1}/edit`, thumbnail: { url: "https://export.example/thumb.png" } } } });
    if ((m = /^\/autofills\/(.+)$/.exec(p))) return pollJob(m[1]!);
    if (p === "/exports" && method === "POST") {
      const pages = ((body as { format?: { pages?: number[] } }).format?.pages ?? [1]).length;
      return startJob(o.exportError ? { status: "failed", error: o.exportError } : { status: "success", urls: Array.from({ length: pages }, (_, k) => `https://export.example/file-${k + 1}?sig=abc`) });
    }
    if ((m = /^\/exports\/(.+)$/.exec(p))) return pollJob(m[1]!);
    return json(404, { code: "not_found", message: p });
  }) as unknown as typeof fetch;

  return { fetch: f, log };
}
