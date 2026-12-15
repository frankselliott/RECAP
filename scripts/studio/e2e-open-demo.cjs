/**
 * Open demo (no sign-in), local stack. Start the server with OPEN_DEMO=1, OPEN_DEMO_EMAIL and
 * OPEN_DEMO_PASSWORD for an account set up by `npm run open-demo-account -- <user-id>`.
 * usage: node scripts/studio/e2e-open-demo.cjs
 */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const OUT = process.env.OUT ?? "/tmp/open-demo";
fs.mkdirSync(OUT, { recursive: true });
let pass = 0;
const ok = (m) => { pass++; console.log("✓ " + m); };
(async () => {
  const b = await chromium.launch();
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();

  await p.goto(`${APP}/`);
  assert.match(await p.locator("h1").innerText(), /From local footage to a finished story/);
  await p.getByTestId("open-studio").click();
  await p.waitForURL(`${APP}/start`);
  assert.ok(!p.url().includes("/sign-in"), "no sign-in on the way in");
  assert.match(await p.locator("h1").innerText(), /Who are you making this story as/);
  assert.ok(await p.getByTestId("start-recap").isVisible());
  assert.ok(await p.getByTestId("start-member").isVisible());
  assert.ok(await p.getByTestId("open-demo-badge").isVisible());
  assert.equal(await p.locator('button:has-text("Sign out")').count(), 0);
  assert.match(await p.getByTestId("open-demo-note").innerText(), /other visitors can see/);
  await p.screenshot({ path: `${OUT}/start.png` });
  ok("opens on RECAP team or member organisation, no sign-in, no sign out");

  await p.goto(`${APP}/sign-in`);
  await p.waitForURL(`${APP}/start`);
  ok("the sign-in page sends visitors to the start");

  await p.getByTestId("start-member").click();
  await p.waitForURL(/\/stories\/new\?as=member/);
  assert.match(await p.locator("h1").first().innerText(), /Which member are you/);
  assert.match(await p.getByTestId("org-list").innerText(), /Stride/);
  ok("choosing a side opens the new-story flow on the organisation step");

  await p.goto(`${APP}/week?view=all`);
  const all = await p.locator("main").innerText();
  assert.doesNotMatch(all, /Coastal Renewables|Regional Clean Power/, "nothing outside the demo organisations");
  ok("the demo account only sees the demo organisations");

  await p.goto(`${APP}/settings/canva`);
  assert.equal(new URL(p.url()).pathname, "/start");
  const r = await p.request.get(`${APP}/api/canva/connect`, { maxRedirects: 0 });
  assert.equal(r.status(), 403);
  ok("Canva settings and connect are closed");

  await b.close();
  console.log(`${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
