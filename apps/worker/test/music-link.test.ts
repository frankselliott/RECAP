import { describe, expect, it } from "vitest";
import { fetchMusicLink, isPublicAddress } from "../src/music-link.js";

describe("music links", () => {
  it("treats private, loopback and link-local addresses as off limits", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["1.1.1.1", "104.16.0.1", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
  });
  it("refuses http, private addresses and names that resolve to them", async () => {
    await expect(fetchMusicLink("http://example.com/a.mp3", "/tmp/x.audio")).rejects.toThrow(/https/);
    await expect(fetchMusicLink("https://169.254.169.254/latest/meta-data", "/tmp/x.audio")).rejects.toThrow(/private/);
    await expect(fetchMusicLink("https://localhost:9/a.mp3", "/tmp/x.audio")).rejects.toThrow(/private/);
  });
});
