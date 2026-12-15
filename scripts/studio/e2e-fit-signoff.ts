/**
 * Run-through fixes, end to end on the local stack:
 *  1. an interview that doesn't match the brief holds the cut with a plain question, and the
 *     editor can make the cut anyway;
 *  2. an organisation with no reviewer account can still sign off: the editor is warned before
 *     approving, is never shown a button they can't use, and records the answer received by email;
 *  3. the package is then built, with the recorded sign-off in the record.
 *
 *   npx tsx scripts/studio/e2e-fit-signoff.ts
 */
import assert from "node:assert/strict";
import { mkdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { APP, api, deliver, worker } from "./client.ts";
import { admin, createDemoStory, DEMO_ASSOCIATIONS, DEMO_EDITOR, ensureAssociation, ensureEditor } from "./seed.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright") as typeof import("playwright");
const FIX = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
const OUT = "/tmp/e2e-fit";
const sb = admin();
let pass = 0;
const ok = (m: string) => { pass++; console.log("• PASS", m); };

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const editor = await ensureEditor(sb);
// A fictional association with no reviewer account at all.
const def = { ...DEMO_ASSOCIATIONS[0]!, slug: "e2e-no-reviewer", name: "No Reviewer Network (fictional)" };
const assoc = await ensureAssociation(sb, def, editor, FIX);
await sb.from("memberships").delete().eq("association_id", assoc);
await sb.from("associations").update({ reviewer_emails: ["reviewer@example.test"] }).eq("id", assoc);

// The brief is about an electric ferry; the interview (fictional computer voice) is about rooftop solar at a food business.
const S = await createDemoStory(sb, assoc, editor, {
  whatIsHappening: "Illustrative: a harbour ferry operator switches its passenger ferry from diesel to an electric drivetrain.",
  audience: "Transport operators",
  desiredOutcome: "Operators see what an electric ferry conversion involves",
}, 21, "Illustrative: the ferry that went electric");
const req = (t: string) => S.requirements.find((r) => r.shot_type === t)!;
await deliver(S.token, "interview.mp4", await readFile(resolve(FIX, "interview-speech.mp4")), [req("medium-interview").id]);
await deliver(S.token, "wide.mp4", await readFile(resolve(FIX, "broll-wide.mp4")), [req("wide-establishing").id]);
await worker();
const r = await api(S.token, "/submit", { body: { consent: true } });
assert.equal(r.body.started, true, JSON.stringify(r.body));
await worker();

const { data: held } = await sb.from("stories").select("status, next_action").eq("id", S.storyId).single();
assert.equal(held!.status, "needs-material", JSON.stringify(held));
assert.match(held!.next_action, /Check the interview/i);
const { data: heldRender } = await sb.from("renders").select("report").eq("story_id", S.storyId).order("version", { ascending: false }).limit(1).single();
const heldFit = (heldRender!.report as { fit?: { reason: string } }).fit;
assert.match(heldFit?.reason ?? "", /right file|never mentions/i);
ok(`a mismatched interview holds the cut, and the next action says so: "${held!.next_action}" (${heldFit!.reason})`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
await page.goto(`${APP}/sign-in`);
await page.fill('input[name="email"]', DEMO_EDITOR.email);
await page.fill('input[name="password"]', DEMO_EDITOR.password);
await Promise.all([page.waitForURL(`${APP}/`), page.click('button:has-text("Sign in")')]);
await page.goto(`${APP}/stories/${S.storyId}`);
assert.match(await page.getByTestId("fit-hold").innerText(), /Is this the right interview\?/);
await page.screenshot({ path: `${OUT}/1-fit-hold.png`, fullPage: true });
await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("make the cut")')]);
await worker();
const { data: cut } = await sb.from("stories").select("status").eq("id", S.storyId).single();
assert.equal(cut!.status, "first-cut-ready");
const { data: rr } = await sb.from("renders").select("report").eq("story_id", S.storyId).order("version", { ascending: false }).limit(1).single();
assert.equal((rr!.report as { fit?: { overridden?: boolean } }).fit?.overridden, true);
ok("the editor confirms it's the right file and the cut is made, recorded as overridden");

const review = `${APP}/stories/${S.storyId}/review`;
await page.goto(review);
assert.match(await page.getByTestId("cut-method").innerText(), /simple rules|Story Studio chose these sentences/);
assert.match(await page.getByTestId("no-reviewer-warning").innerText(), /Nobody at No Reviewer Network/);
while (await page.locator('aside input[name="name"]').count()) {
  await page.locator('aside input[name="name"]').first().fill("Placeholder Speaker");
  await Promise.all([page.waitForLoadState("networkidle"), page.locator('aside button:has-text("Save")').first().click()]);
  await worker();
  await page.goto(review);
}
while (await page.locator('input[name="resolution"]').count()) {
  await page.locator('input[name="resolution"]').first().fill("Illustrative test: confirmed with the speaker.");
  await Promise.all([page.waitForLoadState("networkidle"), page.locator('button:has-text("Confirm")').first().click()]);
  await page.goto(review);
}
await Promise.all([page.waitForLoadState("networkidle"), page.click('button:has-text("Approve (RECAP editor)")')]);
await page.goto(review);
ok("the editor is warned before approving that nobody at the organisation has an account");

assert.equal(await page.locator('button:has-text("Approve (Association)")').count(), 0, "no button the editor can't use");
const box = page.getByTestId("record-signoff");
assert.match(await box.innerText(), /Email reviewer@example\.test/);
await box.locator('input[name="name"]').fill("Placeholder Reviewer");
await box.locator('input[name="role"]').fill("Communications lead (fictional)");
await box.locator('select[name="via"]').selectOption("whatsapp");
await box.locator('textarea[name="said"]').fill("Looks good, approved for our channels.");
await page.screenshot({ path: `${OUT}/2-record-signoff.png`, fullPage: true });
await Promise.all([page.waitForLoadState("networkidle"), box.locator('button:has-text("Record their approval")').click()]);
const { data: ap } = await sb.from("approvals").select("decided_by_label, note").eq("story_id", S.storyId).eq("stage", "association").single();
assert.match(ap!.decided_by_label, /Placeholder Reviewer.*recorded by .*WhatsApp/);
assert.match(ap!.note!, /By WhatsApp: Looks good/);
ok("no dead-end button; the editor records the association's WhatsApp approval, marked as recorded on their behalf");

await worker();
const { data: pkg } = await sb.from("packages").select("manifest").eq("story_id", S.storyId).single();
assert.ok(pkg, "package built");
assert.ok(JSON.stringify(pkg!.manifest).includes("recorded by"), "the record shows who recorded the sign-off");
ok("the package is built, and its record shows the sign-off was recorded on the organisation's behalf");
await browser.close();
console.log(`\n${pass}/5 passed`);
