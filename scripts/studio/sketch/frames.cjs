/** Renders the sketch SVGs to PNG frames. Usage: node scripts/studio/sketch/frames.cjs <work-dir> */
const { chromium } = require("playwright");
const fs = require("fs");
const work = process.argv[2] ?? "/tmp/sketch";
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  fs.mkdirSync(`${work}/png`, { recursive: true });
  for (const f of fs.readdirSync(`${work}/svg`).sort()) {
    await p.setContent(`<html><body style="margin:0">${fs.readFileSync(`${work}/svg/${f}`, "utf8")}</body></html>`);
    await p.screenshot({ path: `${work}/png/${f.replace(".svg", ".png")}` });
  }
  await b.close();
})();
