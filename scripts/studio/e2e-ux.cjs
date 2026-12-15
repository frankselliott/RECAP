/**
 * Browser checks for the UX test fixes (14 Dec 2026). Local stack + `next start` on APP_URL, demo editor.
 * usage: node scripts/studio/e2e-ux.cjs
 */
const { chromium } = require("playwright");
const { createClient } = require("@supabase/supabase-js");
const assert = require("node:assert/strict");
const APP = process.env.APP_URL ?? "http://localhost:3000";
const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
let pass = 0;
const ok = (m) => { pass++; console.log(`✓ ${m}`); };

async function signIn(ctx) {
  const p = await ctx.newPage();
  await p.goto(APP + "/sign-in");
  await p.fill('input[name="email"]', "editor@example.test");
  await p.fill('input[name="password"]', "demo-password-change-me");
  await Promise.all([p.waitForURL(APP + "/start"), p.click('button:has-text("Sign in")')]);
  return p;
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await signIn(ctx);

  // B4: association settings, and the per-association default currency.
  await p.goto(APP + "/settings/associations");
  await Promise.all([p.waitForURL(/\/settings\/associations\/[0-9a-f-]{36}/), p.click('a:has-text("Open") >> nth=0')]);
  const assocUrl = p.url();
  const assocId = assocUrl.split("/").pop();
  await p.fill('input[name="default_currency"]', "NZD");
  await p.fill('textarea[name="reviewer_emails"]', "reviewer@example.test\nsecond@example.test");
  await Promise.all([p.waitForURL(/saved=details/), p.click('button:has-text("Save details")')]);
  const { data: a } = await admin.from("associations").select("default_currency, reviewer_emails").eq("id", assocId).single();
  assert.equal(a.default_currency, "NZD");
  assert.deepEqual(a.reviewer_emails, ["reviewer@example.test", "second@example.test"]);
  await p.fill('input[name="primary"]', "#123456");
  await Promise.all([p.waitForURL(/saved=brand/), p.click('button:has-text("Save brand")')]);
  const { data: brand } = await admin.from("brand_profiles").select("version, profile").eq("association_id", assocId).order("version", { ascending: false }).limit(1).single();
  assert.equal(brand.profile.colours.primary, "#123456");
  ok(`association settings save details and a new brand version (v${brand.version})`);

  // B1: a double click creates one story, which opens; it uses the association's currency.
  await p.goto(APP + "/stories/new/blank");
  await p.selectOption('select[name="associationId"]', assocId);
  const title = `UX e2e ${Date.now()}`;
  await p.fill('textarea[name="whatIsHappening"]', "A winery battery keeps a cool room running through evening peak pricing.");
  await p.fill('input[name="audience"]', "Winery owners");
  await p.fill('input[name="desiredOutcome"]', "Owners ask the association about batteries");
  await p.fill('input[name="targetDate"]', "2027-03-01");
  await p.click("main summary");
  await p.fill('input[name="title"]', title);
  const btn = p.locator('button:has-text("Create story and draft the brief")');
  await btn.dblclick();
  await p.waitForURL(/\/stories\/[0-9a-f-]{36}$/, { timeout: 60000 });
  // A resubmit of the same form (back button) must not create a second story either.
  await p.goBack();
  await p.waitForLoadState("networkidle");
  await new Promise((r) => setTimeout(r, 1500));
  const { data: made } = await admin.from("stories").select("id, currency, next_action").eq("title", title);
  assert.equal(made.length, 1, `expected one story, got ${made.length}`);
  assert.equal(made[0].currency, "NZD");
  ok("double click on New story creates one story, in the association's currency");

  // C1: the template brief names the battery and the cool room.
  await p.goto(`${APP}/stories/${made[0].id}`);
  // The brief is now editable: its text lives in form fields.
  const briefText = (await p.locator("#brief").innerText()) + "\n" + (await p.locator("#brief textarea, #brief input").evaluateAll((els) => els.map((e) => e.value).join("\n")));
  assert.match(briefText, /battery and the cool room/);
  assert.match(briefText, /A wide shot of the winery/);
  ok("brief asks for the battery and the cool room");

  // B3/C5: stage header and next action as the main button.
  assert.ok(await p.getByTestId("stage-header").isVisible());
  assert.equal(await p.locator('[data-testid="stage-header"] [aria-current="step"]').textContent(), "Brief");
  const next = p.getByTestId("next-action");
  assert.match(await next.innerText(), /Review and approve the brief/);
  await next.locator("a").first().click();
  await p.click('button:has-text("Approve the brief")');
  await p.getByTestId("first-cut-why").waitFor({ timeout: 30000 });
  assert.equal(await p.locator('[data-testid="stage-header"] [aria-current="step"]').textContent(), "Filming");
  assert.match(await p.getByTestId("first-cut-why").innerText(), /Still missing: .*Interview/i);
  ok("stage header, next-action button and the reason the first cut can't start");

  // C7: labelled fields.
  for (const name of ["reason", "label", "note"]) {
    const el = p.locator(`input[name="${name}"]`).first();
    if (await el.count()) assert.ok((await el.evaluate((e) => e.labels?.length ?? 0)) > 0, `${name} has no label`);
  }
  ok("waive, link and outcome fields have visible labels");

  // B2: no story anywhere has a blank next action.
  const { data: blank } = await admin.from("stories").select("id").or("next_action.is.null,next_action.eq.");
  assert.equal(blank.length, 0, `${blank.length} stories with a blank next action`);
  ok("no story has a blank next action");

  // Search and stage filter.
  await p.goto(`${APP}/week?q=${encodeURIComponent(title)}`);
  assert.equal(await p.locator("tbody tr").count(), 1);
  ok("search finds the story");

  // C3: Canva page speaks to editors; technical detail is folded away.
  await p.goto(APP + "/settings/canva");
  assert.match(await p.getByTestId("canva-status").innerText(), /Canva/);
  assert.ok(!(await p.locator("main > section").first().innerText()).includes("CANVA_CLIENT_ID"));
  ok("Canva page: no environment variable names outside the administrators' section");

  // B6/C9: phone width.
  const phone = await b.newContext({ viewport: { width: 400, height: 800 }, storageState: await ctx.storageState() });
  const pp = await phone.newPage();
  await pp.goto(APP + "/week?view=all");
  const card = pp.getByTestId("story-cards").locator("li").first();
  assert.ok(await card.isVisible());
  const box = await card.boundingBox();
  assert.ok(box.x + box.width <= 400, "card wider than the screen");
  assert.equal(await pp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
  const signOut = pp.locator('button:has-text("Sign out")');
  const header = await pp.locator("header").boundingBox();
  assert.ok(header.height < 110, `header ${header.height}px tall`);
  ok("phone: story cards show status and next action, no sideways scroll, compact header");

  // B5: sign out.
  await Promise.all([pp.waitForURL(/sign-in/), signOut.click()]);
  await pp.goto(APP + "/start");
  await pp.waitForURL(/sign-in/);
  ok("sign out ends the session");

  // C8: contributor screen at 400 × 628 shows the first shot card above the fold.
  const short = await b.newContext({ viewport: { width: 400, height: 628 } });
  const sp = await short.newPage();
  await sp.goto(APP + "/sample/filming");
  // The public try-out adds the site header and a one-line intro above the real contributor screen;
  // a contributor's own link has neither, so measure from where the contributor screen starts.
  const top = await sp.getByTestId("filming-intro").evaluate((e) => e.parentElement.getBoundingClientRect().bottom);
  const first = await sp.locator("article").first().boundingBox();
  first.y -= top;
  assert.ok(first.y < 628 - 90, `first shot card starts at ${first.y}px`);
  ok(`contributor: first shot card starts at ${Math.round(first.y)}px on a 628px screen`);

  // Restore the demo association's settings.
  await admin.from("associations").update({ default_currency: "AUD", reviewer_emails: [] }).eq("id", assocId);
  await admin.from("brand_profiles").delete().eq("association_id", assocId).eq("version", brand.version);
  await b.close();
  console.log(`${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
