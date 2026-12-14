/**
 * Leadership demo checks against a running `next start` (no sign-in, no worker needed):
 *   - every /demo page opens without an account and is labelled illustrative
 *   - the demo makes no calls to the database, storage, the contributor API or Canva
 *   - the simulated phone assignment works end to end and uploads nothing
 *   - every file the completed example points at exists
 *
 *   npx tsx scripts/studio/e2e-demo.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { APP } from "./client.ts";

const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");
const results: { check: string; ok: boolean; detail?: string }[] = [];
async function check(name: string, fn: () => Promise<string | void>) {
  try {
    const d = await fn();
    results.push({ check: name, ok: true });
    console.log("• PASS", name, d ?? "");
  } catch (e) {
    results.push({ check: name, ok: false, detail: String(e) });
    console.log("• FAIL", name, e);
  }
}
const PAGES = ["/demo", "/demo/story", "/demo/workflow", "/demo/workflow/contributor"];
const browser = await chromium.launch();

await check("every demo page opens without an account, is labelled illustrative, and logs no errors", async () => {
  const ctx = await browser.newContext();
  for (const u of PAGES) {
    const p = await ctx.newPage();
    const errors: string[] = [];
    p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    const r = await p.goto(APP + u, { waitUntil: "networkidle" });
    assert.equal(r?.status(), 200, u);
    assert.ok(!p.url().includes("/sign-in"), `${u} redirected to sign-in`);
    assert.match((await p.textContent("body")) ?? "", /Illustrative demonstration/, u);
    assert.deepEqual(errors, [], `${u}: ${errors.join("; ")}`);
  }
  await ctx.close();
});

await check("the simulated phone assignment works and sends nothing off the device", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  const sent: string[] = [];
  p.on("request", (r) => {
    const u = new URL(r.url());
    if (r.method() !== "GET" || u.port === "54321" || u.pathname.startsWith("/api/") || u.hostname.includes("canva")) sent.push(`${r.method()} ${r.url()}`);
  });
  await p.goto(APP + "/demo/workflow/contributor", { waitUntil: "networkidle" });
  await p.check('#consent input[type="checkbox"]');
  await p.click('button:has-text("I\'ve finished")');
  await p.getByText("Still needed").waitFor();
  const video = { name: "my-take.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(200_000, 1) };
  const inputs = p.locator('article input[type="file"]');
  await inputs.nth(0).setInputFiles(video); // interview card
  await inputs.nth(1).setInputFiles({ ...video, name: "site-wide.mp4" }); // wide shot card
  await p.getByText("2 of 2 essential shots added").waitFor({ timeout: 10_000 });
  await p.getByText("Looks good").first().waitFor({ timeout: 10_000 });
  await p.click('button:has-text("I\'ve finished")');
  await p.getByText("This demo uploaded and processed nothing").waitFor();
  assert.deepEqual(sent, [], sent.join("\n"));
  await ctx.close();
  return "2 of 2 essential shots, finished, 0 requests sent";
});

await check("every file the completed example points at exists and is served", async () => {
  const dir = resolve("apps/web/public/demo/solar-food-line");
  const d = JSON.parse(readFileSync(join(dir, "demo.json"), "utf8")) as { files: Record<string, string>; footage: { still: string }[]; versions: unknown[]; approvals: unknown[]; label: string };
  assert.match(d.label, /Illustrative/);
  const names = [...Object.values(d.files), ...d.footage.map((f) => f.still), "landscape-16x9.vtt", "screens/review.jpg", "screens/stories.jpg", "screens/contributor-phone.jpg"];
  for (const n of names) {
    assert.ok(existsSync(join(dir, n)), `missing ${n}`);
    const r = await fetch(`${APP}/demo/solar-food-line/${n}`, { method: "HEAD" });
    assert.equal(r.status, 200, n);
  }
  assert.equal(d.approvals.length, 2); // editor, then association;
  return `${names.length} files`;
});

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
