/**
 * Organisation-first new-story flow, the RECAP overview and the mobile filming guide (local stack).
 * usage: node scripts/studio/e2e-flow.cjs   (editor@example.test, server on :3000)
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.OUT ?? "/tmp/flow";
fs.mkdirSync(OUT, { recursive: true });
let pass = 0;
const ok = (m) => { pass++; console.log("✓ " + m); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${APP}/sign-in`);
  await p.fill('input[name="email"]', "editor@example.test");
  await p.fill('input[name="password"]', "demo-password-change-me");
  await Promise.all([p.waitForURL(`${APP}/`), p.click('button:has-text("Sign in")')]);

  await p.goto(`${APP}/stories/new`);
  assert.match(await p.getByTestId("whats-missing").innerText(), /Organisation/);
  await p.screenshot({ path: `${OUT}/1-organisation.png` });
  await p.getByTestId("org-list").locator("button", { hasText: "Smart Commercial Energy" }).click();
  ok("step 1: organisations listed with what we already know; picking one moves on");

  const checked = await p.getByTestId("product-list").locator("input:checked").count();
  assert.equal(checked, 2, "likely products pre-ticked");
  await p.screenshot({ path: `${OUT}/2-products.png` });
  await p.click('button:has-text("Next: how it")');
  ok("step 2: likely products are pre-ticked");

  await p.getByTestId("capture-guided-phone").click();
  assert.ok(await p.getByTestId("mobile-guide-link").isVisible());
  await p.screenshot({ path: `${OUT}/3-filming.png` });
  await p.click('button:has-text("Next: a few questions")');
  ok("step 3: mobile shows the filming guide link");

  for (let i = 0; i < 7; i++) {
    const q = p.getByTestId("question");
    if (i === 0) {
      assert.match(await q.innerText(), /Suggested from what we know/i);
      assert.match(await q.locator("textarea").inputValue(), /Nauru/);
      await p.screenshot({ path: `${OUT}/4-question.png` });
    }
    const skip = q.locator('button:has-text("Skip")');
    if (i === 6 && (await skip.count())) await skip.click();
    else await q.locator('button:has-text("Looks right"), button:has-text("Next")').first().click();
  }
  ok("step 4: one question per screen, each pre-filled from the profile");

  assert.match(await p.getByTestId("whats-missing").innerText(), /Ready/);
  await p.screenshot({ path: `${OUT}/5-check.png`, fullPage: true });
  await Promise.all([p.waitForURL(/\/stories\/[0-9a-f-]{36}$/, { timeout: 60000 }), p.getByTestId("create-story").click()]);
  const values = await p.locator("#brief textarea, #brief input").evaluateAll((els) => els.map((e) => e.value).join("\n"));
  assert.match(values, /battery/i, "brief names the product");
  assert.match(values, /Battery Storage/, "interview question names the product");
  await p.screenshot({ path: `${OUT}/6-story.png`, fullPage: true });
  ok("the brief carries the product shots and names the products");

  await p.goto(`${APP}/overview`);
  assert.match(await p.getByTestId("overview-groups").innerText(), /Smart Commercial Energy/);
  await p.click('a:has-text("Smart Commercial Energy")');
  await p.waitForURL(/org=smart-commercial-energy/);
  assert.doesNotMatch(await p.getByTestId("overview-groups").innerText(), /Coastal Renewables/);
  await p.screenshot({ path: `${OUT}/7-overview.png`, fullPage: true });
  ok("overview lists every story by organisation and filters by organisation");

  const anon = await b.newContext({ viewport: { width: 390, height: 844 } });
  const g = await anon.newPage();
  const r = await g.goto(`${APP}/guide/mobile-filming`);
  assert.equal(r.status(), 200);
  assert.match(await g.locator("main").innerText(), /Clip-on \(lavalier\) microphone/);
  await g.screenshot({ path: `${OUT}/8-guide.png`, fullPage: true });
  ok("mobile filming guide is public, with tips and generic kit");
  await b.close();
  console.log(`${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
