/**
 * Public pages: front door, sample story, filming guide try-out, how it works. No account, nothing
 * uploaded, no database. Checks the ten-second test, honesty labels, the film and running order,
 * the filming guide's progress and finish, phone widths, and the old /demo redirects.
 *
 *   node scripts/studio/e2e-public.cjs            (APP_URL defaults to http://localhost:3000)
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

const APP = process.env.APP_URL ?? "http://localhost:3000";
const CLIP = path.resolve(__dirname, "../../fixtures/media/broll-wide.mp4");
let pass = 0;
const ok = (m) => { pass++; console.log(`  ✓ ${m}`); };

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  ctx.on("page", (pg) => pg.on("pageerror", (e) => errors.push(String(e))));
  const p = await ctx.newPage();
  const uploads = [];
  p.on("request", (r) => { if (/\/api\/contributor|supabase|\/storage\//.test(r.url())) uploads.push(r.url()); });

  // Front door: what it is, the two actions, and the disclosure, all above the fold.
  await p.goto(`${APP}/`);
  assert.match(await p.locator("h1").innerText(), /From local footage to a finished story/);
  for (const id of ["cta-sample", "disclosure"]) {
    const box = await p.getByTestId(id).boundingBox();
    assert.ok(box && box.y + box.height < 900, `${id} above the fold`);
  }
  assert.match(await p.getByTestId("disclosure").innerText(), /independent working prototype/i);
  assert.match(await p.getByTestId("disclosure").innerText(), /not a RECAP product/i);
  assert.match(await p.getByTestId("disclosure").innerText(), /developed in response to RECAP.s communications pilot/i);
  assert.equal(await p.locator('img[src*="logo"]').count(), 0, "no logos on the front door");
  ok("front door: purpose, sample story, how it works and the disclosure above the fold");

  // Sample story: honest label, film, running order seeks, both shapes, the editor's notes.
  await Promise.all([p.waitForURL(/\/sample$/), p.getByTestId("cta-sample").click()]);
  assert.match(await p.getByTestId("sample-disclosure").innerText(), /fictional.*synthetic.*drawings/s);
  // The real places under the drawings are credited, with their licences.
  const credits = await p.getByTestId("credits").textContent();
  for (const l of ["CC BY 3.0", "CC BY-SA 4.0", "CC0"]) assert.ok(credits.includes(l), `credit for ${l}`);
  const video = p.getByTestId("sample-video");
  assert.ok(await video.isVisible());
  await p.locator('ol[aria-label^="Running order"] button').nth(2).click();
  const t = await video.evaluate((v) => v.currentTime);
  assert.ok(t > 25 && t < 35, `seeked to ${t}`);
  ok("sample story: film plays from any line of the running order");
  await p.getByRole("button", { name: /Vertical/ }).click();
  assert.match(await video.getAttribute("src"), /9x16/);
  await p.getByRole("button", { name: /Landscape/ }).click();
  ok("sample story: landscape and vertical versions");
  assert.equal(await p.getByTestId("received-files").locator("li").count(), 6);
  assert.ok((await p.getByTestId("review-notes").locator("li").count()) >= 3);
  assert.match(await p.getByTestId("package-drafts").innerText(), /Written story draft[\s\S]*Social posts/);
  assert.match(await p.getByTestId("brand-preview").innerText(), /.+/);
  assert.match(await p.locator("#how-made").innerText(), /How this sample was made/);
  ok("sample story: inputs, drafts, editor's notes, sign-off and how it was made");

  // Filming guide: the real contributor screen with uploads off.
  await p.goto(`${APP}/sample/filming`);
  assert.match(await p.getByTestId("filming-intro").innerText(), /nothing you pick is uploaded/);
  const count = p.getByTestId("progress-count");
  assert.match(await count.innerText(), /^0 of (\d+) essential shots received/);
  const n = Number((await count.innerText()).match(/of (\d+)/)[1]);
  assert.match(await p.getByTestId("still-needed").innerText(), /Still needed: 1\./);
  assert.ok(await p.getByTestId("interview-tips").isVisible());
  assert.ok((await p.getByTestId("shot-length").count()) >= n);
  await p.locator('article input[type="file"]').first().setInputFiles(CLIP);
  await p.waitForFunction(() => /^1 of/.test(document.querySelector('[data-testid="progress-count"]')?.textContent ?? ""), null, { timeout: 30000 });
  assert.match(await p.getByTestId("shot-state").first().innerText(), /Received/);
  ok(`filming guide: a picked clip counts (1 of ${n}) and the shot shows Received`);
  await p.getByTestId("pro-toggle").click();
  assert.equal(await p.getByTestId("pro-toggle").getAttribute("aria-pressed"), "true");
  assert.ok((await p.getByTestId("pro-technical").count()) > 0);
  await p.getByTestId("pro-toggle").click();
  ok("filming guide: short version for crews switches on and off");
  for (let i = 1; i < n; i++) await p.locator("article").nth(i).locator('input[type="file"]').first().setInputFiles(CLIP);
  await p.getByTestId("all-received").waitFor({ timeout: 60000 });
  await p.locator("#consent input").check();
  await p.getByRole("button", { name: "I've finished" }).click();
  await p.getByTestId("finished").waitFor();
  assert.equal(uploads.length, 0, `nothing sent: ${uploads.join(", ")}`);
  ok("filming guide: every essential shot in, finish works, nothing left the browser");

  // How it works: four steps, example week, what is real today.
  await p.goto(`${APP}/how-it-works`);
  assert.equal(await p.getByTestId("steps").locator("> li").count(), 4);
  assert.match(await p.locator("main").innerText(), /not a schedule RECAP has adopted/);
  assert.match(await p.getByTestId("status-table").innerText(), /Not built, on purpose/);
  ok("how it works: four steps, example week, what works today");

  // Old demo links still land somewhere useful.
  for (const [from, to] of [["/demo", "/sample"], ["/demo/story", "/sample"], ["/demo/workflow", "/how-it-works"], ["/demo/workflow/contributor", "/sample/filming"]]) {
    await p.goto(APP + from);
    assert.equal(new URL(p.url()).pathname, to);
  }
  ok("old /demo links redirect to the new pages");

  // Phone width: nothing wider than the screen.
  const phone = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
  for (const u of ["/", "/sample", "/sample/filming", "/how-it-works"]) {
    await phone.goto(APP + u);
    const over = await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 1, `${u} is ${over}px too wide`);
  }
  ok("390 px phone: no sideways scrolling");

  assert.deepEqual(errors, []);
  ok("no script errors");
  await b.close();
  console.log(`${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
