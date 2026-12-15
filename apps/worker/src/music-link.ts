import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { get, type RequestOptions } from "node:https";
import { isIP, type LookupFunction } from "node:net";

/**
 * Fetch a music track from a link an editor pasted. The link is untrusted, so:
 * https only; every address it resolves to (on each redirect, at connect time) must be public;
 * at most 3 redirects; the response must be audio; at most MAX_BYTES; 60 s overall.
 */
export const MUSIC_MAX_BYTES = 60 * 1024 * 1024;
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)(\?|#|$)/i;

export function isPublicAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    if (a === 10 || a === 127 || a === 0 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // carrier-grade NAT
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (v === 6) {
    const x = ip.toLowerCase();
    if (x === "::" || x === "::1") return false;
    if (x.startsWith("fe8") || x.startsWith("fe9") || x.startsWith("fea") || x.startsWith("feb")) return false; // link-local
    if (x.startsWith("fc") || x.startsWith("fd")) return false; // unique local
    if (x.startsWith("ff")) return false; // multicast
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x);
    if (mapped) return isPublicAddress(mapped[1]!);
    return true;
  }
  return false;
}

const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 4);
    const list = addresses as unknown as LookupAddress[];
    const bad = list.find((a) => !isPublicAddress(a.address));
    if (!list.length || bad) return callback(new Error("That music link points to a private address."), "", 4);
    if ((options as { all?: boolean }).all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
};

export async function fetchMusicLink(link: string, dest: string): Promise<{ bytes: number; contentType: string }> {
  let url = new URL(link);
  const deadline = Date.now() + 60_000;
  for (let hop = 0; hop <= 3; hop++) {
    if (url.protocol !== "https:") throw new Error("Music links must start with https://.");
    if (isIP(url.hostname.replace(/^\[|\]$/g, "")) && !isPublicAddress(url.hostname.replace(/^\[|\]$/g, ""))) throw new Error("That music link points to a private address.");
    const res = await new Promise<import("node:http").IncomingMessage>((resolve, reject) => {
      const opts: RequestOptions = { lookup: safeLookup, timeout: Math.max(1000, deadline - Date.now()), headers: { "user-agent": "StoryStudio/1.0 (music fetch)", accept: "audio/*,application/octet-stream;q=0.5" } };
      const req = get(url, opts, resolve);
      req.on("timeout", () => req.destroy(new Error("The music link took too long to answer.")));
      req.on("error", reject);
    });
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (status !== 200) {
      res.resume();
      throw new Error(`The music link answered with an error (${status}).`);
    }
    const type = String(res.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    const audio = type.startsWith("audio/") || ((type === "application/octet-stream" || type === "binary/octet-stream") && AUDIO_EXT.test(url.pathname));
    if (!audio) {
      res.resume();
      throw new Error(type.startsWith("text/html") ? "The music link opens a web page, not an audio file. Use a direct link to the file, or upload it." : "The music link isn't an audio file.");
    }
    const declared = Number(res.headers["content-length"] ?? 0);
    if (declared > MUSIC_MAX_BYTES) {
      res.resume();
      throw new Error("The music file is too large (over 60 MB).");
    }
    let bytes = 0;
    try {
      await new Promise<void>((resolve, reject) => {
        const out = createWriteStream(dest);
        const timer = setTimeout(() => res.destroy(new Error("The music download took too long.")), Math.max(1000, deadline - Date.now()));
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > MUSIC_MAX_BYTES) res.destroy(new Error("The music file is too large (over 60 MB)."));
        });
        res.on("error", (e) => { clearTimeout(timer); out.destroy(); reject(e); });
        out.on("error", (e) => { clearTimeout(timer); reject(e); });
        out.on("finish", () => { clearTimeout(timer); resolve(); });
        res.pipe(out);
      });
    } catch (e) {
      await rm(dest, { force: true });
      throw e;
    }
    return { bytes, contentType: type };
  }
  throw new Error("The music link redirects too many times.");
}
