import { createHash, randomBytes } from "node:crypto";

/** Contributor link secret: 32 random bytes, URL-safe. Only its SHA-256 is stored. */
export function newLinkToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const looksLikeToken = (t: string) => /^[A-Za-z0-9_-]{43}$/.test(t);
