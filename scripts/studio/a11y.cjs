/** Accessibility (axe-core: WCAG 2.1 A/AA + best practice) and phone-width overflow check across the app. */
const { chromium } = require("playwright");
const fs = require("fs");
const axe = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
// usage: node scripts/studio/a11y.cjs <story-id> /c/<contributor-token>   (local stack, demo editor)
const [sid, token] = process.argv.slice(2);
const APP = process.env.APP_URL ?? "http://localhost:3000";
(async () => {
  const b = await chromium.launch();
  const out = [];
  async function audit(ctx, path, label) {
    const p = await ctx.newPage();
    await p.goto(APP + path, { waitUntil: "networkidle" });
    await p.addScriptTag({ content: axe });
    const r = await p.evaluate(async () => await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }));
    for (const v of r.violations) out.push(`${label} ${path} | ${v.impact} | ${v.id}: ${v.help} | ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" ; ")}`);
    // horizontal overflow at this viewport
    const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) out.push(`${label} ${path} | overflow | page is ${over}px wider than the screen`);
    await p.close();
  }
  for (const [vp, label] of [[{ width: 1280, height: 900 }, "desk"], [{ width: 360, height: 740 }, "phone"]]) {
    const anon = await b.newContext({ viewport: vp });
    for (const u of ["/sign-in", "/guide/mobile-filming", "/demo", "/demo/story", "/demo/workflow", "/demo/workflow/contributor", token]) await audit(anon, u, label);
    const ed = await b.newContext({ viewport: vp });
    const p = await ed.newPage();
    await p.goto(APP + "/sign-in");
    await p.fill('input[name="email"]', "editor@example.test");
    await p.fill('input[name="password"]', "demo-password-change-me");
    await Promise.all([p.waitForURL(APP + "/"), p.click('button:has-text("Sign in")')]);
    for (const u of ["/", "/overview", "/stories/new", "/stories/new/blank", `/stories/${sid}`, `/stories/${sid}/review`, "/settings/canva", "/settings/associations"]) await audit(ed, u, label);
  }
  console.log(out.join("\n") || "no violations");
  await b.close();
})();
