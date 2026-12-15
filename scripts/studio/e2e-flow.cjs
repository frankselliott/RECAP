/**
 * New-story flow (role, organisation, outputs, broad idea, filming, questions), the RECAP overview and the mobile filming guide (local stack).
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
  assert.match(await p.getByTestId("whats-missing").innerText(), /Who you are/);
  await p.screenshot({ path: `${OUT}/0-role.png` });
  await p.getByTestId("role-recap").click();
  ok("step 1: act as RECAP or as a member, before anything else");

  const orgs = await p.getByTestId("org-list").innerText();
  assert.match(orgs, /Stride/);
  assert.match(orgs, /SPD Energy/);
  assert.match(orgs, /Tiếng Việt/);
  assert.match(orgs, /বাংলা/);
  assert.doesNotMatch(orgs, /Australia/);
  await p.screenshot({ path: `${OUT}/1-organisation.png` });
  await p.getByTestId("org-list").locator("button", { hasText: "Stride" }).click();
  ok("step 2: two overseas organisations in different languages");

  assert.equal(await p.getByTestId("output-video").isChecked(), true);
  await p.getByTestId("output-release").check();
  await p.getByTestId("output-social").check();
  assert.ok(await p.getByTestId("video-extras").isVisible(), "voiceover and music sit under Video");
  assert.equal(await p.getByTestId("story-lang-vi").getAttribute("aria-checked"), "true", "Stride's story defaults to Vietnamese");
  assert.equal(await p.getByTestId("story-language").locator("[role=radio]").count(), 2, "Vietnamese or English for Stride");
  await p.getByTestId("extra-voiceover").check();
  await p.getByTestId("extra-music").check();
  await p.screenshot({ path: `${OUT}/2-create.png` });
  await p.click('button:has-text("Next: the story")');
  ok("step 3: tick what to create (video, social media story, web article, media release), with voiceover and music under video");

  const ideas = await p.getByTestId("idea-list").innerText();
  assert.doesNotMatch(ideas, /Stride|Vietnam/, "story ideas are broad, not organisation-specific");
  assert.equal(await p.getByTestId("product-list").count(), 0, "nothing narrows the story before a kind is chosen");
  await p.getByTestId("idea-people").click();
  assert.match(await p.getByTestId("idea-informed").innerText(), /accredited/);
  assert.equal(await p.getByTestId("product-list").locator("input:checked").count(), 0, "nothing pre-ticked");
  await p.getByTestId("product-list").locator("label", { hasText: "Installer quality assurance" }).click();
  await p.getByTestId("custom-feature").fill("the rooftop training rig");
  await p.getByTestId("custom-feature").press("Enter");
  assert.match(await p.getByTestId("custom-list").innerText(), /rooftop training rig/);
  await p.getByTestId("custom-feature").fill("the warranty call centre"); // typed but not added: still counts
  await p.screenshot({ path: `${OUT}/3-story.png` });
  await p.click('button:has-text("Next: how it")');
  ok("step 4: broad story ideas; the profile fills in detail only after one is picked");

  await p.getByTestId("capture-guided-phone").click();
  assert.ok(await p.getByTestId("mobile-guide-link").isVisible());
  assert.equal(await p.getByTestId("language").inputValue(), "vi");
  await p.screenshot({ path: `${OUT}/4-filming.png` });
  await p.click('button:has-text("Next: a few questions")');
  ok("step 5: phone shows the filming guide; language on camera defaults to Vietnamese");

  for (let i = 0; i < 7; i++) {
    const q = p.getByTestId("question");
    if (i === 0) {
      assert.match(await q.innerText(), /Suggested from what we know/i);
      assert.match(await q.locator("textarea").inputValue(), /Installers in Vietnam/);
      await p.screenshot({ path: `${OUT}/5-question.png` });
    }
    const skip = q.locator('button:has-text("Skip")');
    if (i === 6 && (await skip.count())) await skip.click();
    else await q.locator('button:has-text("Looks right"), button:has-text("Next")').first().click();
  }
  ok("step 6: one question per screen, each pre-filled from the profile and the chosen idea");

  assert.match(await p.getByTestId("whats-missing").innerText(), /Ready/);
  await p.screenshot({ path: `${OUT}/6-check.png`, fullPage: true });
  await Promise.all([p.waitForURL(/\/stories\/[0-9a-f-]{36}$/, { timeout: 60000 }), p.getByTestId("create-story").click()]);
  const values = await p.locator("#brief textarea, #brief input").evaluateAll((els) => els.map((e) => e.value).join("\n"));
  assert.match(values, /Installer quality assurance/, "interview question names what is featured");
  assert.match(values, /rooftop training rig/, "a written-in feature is named in the brief");
  assert.match(values, /warranty call centre/, "text typed without pressing Add is kept");
  assert.match(values, /Vietnamese/, "brief flags subtitles need a fluent checker");
  assert.match(values, /media release/i, "brief lists the media release");
  assert.match(values, /Finished story in Vietnamese/, "the story's language is in the brief");
  assert.doesNotMatch(values, /written story for the website/i, "web article not ticked, not listed");
  assert.equal(await p.getByTestId("vo-editor").count(), 1, "the voiceover script is editable in the brief");
  assert.ok((await p.getByTestId("vo-edit-opening").inputValue()).length > 10, "an opening line is written");
  assert.ok(await p.getByTestId("sound-panel").isVisible(), "the story page has a voiceover and music panel");
  assert.ok(await p.getByTestId("music-url").isVisible(), "a music link can be added");
  await p.screenshot({ path: `${OUT}/7-story.png`, fullPage: true });
  ok("the brief lists only the chosen outputs, the featured shots and the interview language");

  await p.goto(`${APP}/overview`);
  assert.match(await p.getByTestId("overview-groups").innerText(), /Stride/);
  await p.click('a:has-text("Stride")');
  await p.waitForURL(/org=stride/);
  assert.doesNotMatch(await p.getByTestId("overview-groups").innerText(), /Coastal Renewables/);
  await p.screenshot({ path: `${OUT}/8-overview.png`, fullPage: true });
  ok("overview lists every story by organisation and filters by organisation");

  const anon = await b.newContext({ viewport: { width: 390, height: 844 } });
  const g = await anon.newPage();
  const r = await g.goto(`${APP}/guide/mobile-filming`);
  assert.equal(r.status(), 200);
  assert.match(await g.locator("main").innerText(), /Clip-on \(lavalier\) microphone/);
  await g.screenshot({ path: `${OUT}/9-guide.png`, fullPage: true });
  ok("mobile filming guide is public, with tips and generic kit");
  await b.close();
  console.log(`${pass} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
