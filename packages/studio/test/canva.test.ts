import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canvaFromEnv, missingCanvaConfig, seal, unseal } from "../src/canva.js";

describe("Canva server connection", () => {
  const k = randomBytes(32).toString("base64");
  it("seals tokens so the stored value reveals nothing and tampering is detected", () => {
    const s = seal('{"accessToken":"abc"}', k);
    expect(s).not.toContain("abc");
    expect(unseal(s, k)).toBe('{"accessToken":"abc"}');
    const parts = s.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => unseal(parts.join("."), k)).toThrow();
    expect(() => unseal(s, randomBytes(32).toString("base64"))).toThrow();
  });
  it("reports exactly which server settings are missing, and falls back without touching the database", async () => {
    expect(missingCanvaConfig({})).toEqual(["CANVA_CLIENT_ID", "CANVA_CLIENT_SECRET", "CANVA_TOKEN_KEY"]);
    const r = await canvaFromEnv({} as never, { clientId: "x" });
    expect(r).toMatchObject({ ok: false, state: "not-configured" });
  });
});
