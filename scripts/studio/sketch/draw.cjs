/**
 * Hand-sketched scenes for the public sample film, drawn with rough.js (pencil-like strokes and
 * hatching) over real backgrounds. Every frame redraws the lines with a new seed, so they "boil" like
 * hand-drawn animation. The backgrounds are stills from openly licensed footage (credited on /sample);
 * every person in the film is drawn, none is photographed.
 *
 *   node scripts/studio/sketch/draw.cjs <work-dir>     (needs <work>/bg/bg_<scene>.jpg, from sketch/bg/, and <work>/rough.js; see sketch/bg/README.md)
 */
const { chromium } = require("playwright");
const fs = require("fs");
const work = process.argv[2] ?? "/tmp/sk3";
const FRAMES = 12;

// Runs in the page: draws one scene, variant v (0..11), with rough.js.
function drawScene(name, v) {
  const svg = document.getElementById("s");
  const rc = rough.svg(svg);
  const seed = v + 1;
  const INK = "#1d1d1f", SKIN = "#c08a5f", SHIRT = "#2f6f9a", CAP = "#e0a63a";
  const base = { seed, roughness: 1.9, bowing: 1.4, stroke: INK, strokeWidth: 4.2, fillWeight: 2.4, hachureGap: 10 };
  const add = (n) => svg.appendChild(n);
  const halo = (fn, d, o = {}) => { add(fn({ ...base, ...o, stroke: "#ffffff", strokeWidth: 16, fill: undefined, roughness: 1.2 })); add(fn({ ...base, ...o })); };
  const path = (d, o) => halo((opt) => rc.path(d, opt), d, o);
  const ell = (x, y, w, h, o) => halo((opt) => rc.ellipse(x, y, w, h, opt), null, o);
  const rect = (x, y, w, h, o) => halo((opt) => rc.rectangle(x, y, w, h, opt), null, o);
  const line = (a, b, c, d, o) => halo((opt) => rc.line(a, b, c, d, opt), null, o);
  const text = (x, y, s, size, fill) => { const t = document.createElementNS("http://www.w3.org/2000/svg", "text"); t.setAttribute("x", x); t.setAttribute("y", y); t.setAttribute("font-size", size); t.setAttribute("font-family", "monospace"); t.setAttribute("fill", fill); t.setAttribute("text-anchor", "middle"); t.textContent = s; add(t); };

  function person(cx, top, s, { mouth = 0, cap = true, shirt = SHIRT } = {}) {
    path(`M${cx - 175 * s} ${top + 560 * s} C${cx - 180 * s} ${top + 330 * s} ${cx - 120 * s} ${top + 250 * s} ${cx} ${top + 245 * s} C${cx + 120 * s} ${top + 250 * s} ${cx + 180 * s} ${top + 330 * s} ${cx + 175 * s} ${top + 560 * s}`, { fill: shirt, fillStyle: "hachure", hachureAngle: -50 });
    path(`M${cx - 45 * s} ${top + 250 * s} L${cx} ${top + 320 * s} L${cx + 45 * s} ${top + 250 * s}`, {});
    rect(cx - 24 * s, top + 180 * s, 48 * s, 70 * s, { fill: SKIN, fillStyle: "solid" });
    ell(cx, top + 120 * s, 135 * s, 160 * s, { fill: SKIN, fillStyle: "solid" });
    if (cap) { path(`M${cx - 70 * s} ${top + 95 * s} C${cx - 60 * s} ${top + 20 * s} ${cx + 60 * s} ${top + 20 * s} ${cx + 70 * s} ${top + 95 * s} Z`, { fill: CAP, fillStyle: "cross-hatch", hachureGap: 8 }); line(cx + 30 * s, top + 92 * s, cx + 120 * s, top + 102 * s, {}); }
    ell(cx - 26 * s, top + 122 * s, 10 * s, 10 * s, { fill: INK, fillStyle: "solid" });
    ell(cx + 26 * s, top + 122 * s, 10 * s, 10 * s, { fill: INK, fillStyle: "solid" });
    if (mouth) ell(cx, top + 172 * s, 30 * s, 20 * s * mouth, { fill: "#5a1f1f", fillStyle: "solid" });
    else path(`M${cx - 18 * s} ${top + 168 * s} Q${cx} ${top + 178 * s} ${cx + 18 * s} ${top + 168 * s}`, {});
  }
  function walker(cx, top, s, step, load) {
    if (load) { ell(cx, top - 10 * s, 300 * s, 120 * s, { fill: "#c9a640", fillStyle: "zigzag", hachureGap: 7 }); }
    ell(cx, top + 70 * s, 90 * s, 105 * s, { fill: SKIN, fillStyle: "solid" });
    if (load) { line(cx - 60 * s, top + 70 * s, cx - 70 * s, top - 20 * s, {}); line(cx + 60 * s, top + 70 * s, cx + 70 * s, top - 20 * s, {}); }
    path(`M${cx - 85 * s} ${top + 140 * s} L${cx + 85 * s} ${top + 140 * s} L${cx + 70 * s} ${top + 420 * s} L${cx - 70 * s} ${top + 420 * s} Z`, { fill: "#f1ede4", fillStyle: "hachure", hachureAngle: 60 });
    line(cx - 40 * s, top + 420 * s, cx - 55 * s - step * s, top + 640 * s, { strokeWidth: 9 });
    line(cx + 40 * s, top + 420 * s, cx + 55 * s + step * s, top + 640 * s, { strokeWidth: 9 });
  }

  const wob = [0, 1, 0.5, 1, 0, 0.7, 0.2, 1, 0.4, 0.9, 0, 0.6][v];
  if (name === "interview") {
    person(840, 260, 1.4, { mouth: wob }); // near the middle so the vertical cut keeps him
  } else if (name === "road") {
    const y = 610 + (v % 2) * 4;
    ell(880, y + 240, 140, 140, { strokeWidth: 9 }); ell(1060, y + 240, 140, 140, { strokeWidth: 9 });
    path(`M880 ${y + 240} L950 ${y + 140} L1040 ${y + 140} L1060 ${y + 240}`, { strokeWidth: 7 });
    rect(930, y + 115, 120, 40, { fill: "#c0392b", fillStyle: "solid" });
    path(`M975 ${y + 120} L955 ${y - 10} L1020 ${y - 10} L1030 ${y + 120} Z`, { fill: SHIRT, fillStyle: "hachure" });
    ell(990, y - 55, 85, 95, { fill: SKIN, fillStyle: "solid" });
    path(`M945 ${y - 70} C950 ${y - 130} 1030 ${y - 130} 1035 ${y - 70} Z`, { fill: CAP, fillStyle: "cross-hatch" });
    line(1020, y + 30, 1090, y + 110, {});
    for (let i = 0; i < 3; i++) line(720 - ((v * 25) % 75) - i * 40, y + 120 + i * 50, 800 - ((v * 25) % 75) - i * 40, y + 120 + i * 50, { strokeWidth: 3 });
  } else if (name === "panels") {
    const dx = [0, 30, 60, 90, 120, 150, 120, 90, 60, 30, 0, -30][v];
    ell(1240 + dx, 500, 340, 230, { fill: "#f4f1ea", fillStyle: "zigzag", hachureGap: 8 }); // cloth
    path(`M${1250 + dx} 600 C${1260 + dx} 750 ${1300 + dx} 900 ${1340 + dx} 1080 L${1560 + dx} 1080 C${1500 + dx} 880 ${1450 + dx} 720 ${1430 + dx} 580 Z`, { fill: SKIN, fillStyle: "solid" });
    for (let i = 0; i < 4; i++) line(1000 + dx - i * 60, 380 + i * 35, 1060 + dx - i * 60, 360 + i * 35, { strokeWidth: 3 });
  } else if (name === "paddy") {
    rect(930, 560, 150, 120, { fill: "#d6d0c2", fillStyle: "solid" }); text(1005, 635, "PUMP", 34, INK);
    const off = v * 20;
    add(rc.path(`M1000 560 C980 400 900 250 760 60`, { ...base, stroke: "#bfe3ff", strokeWidth: 10, strokeLineDash: [40, 28], strokeLineDashOffset: -off }));
    add(rc.path(`M1080 640 C1300 700 1600 760 1910 820`, { ...base, stroke: "#bfe3ff", strokeWidth: 10, strokeLineDash: [40, 28], strokeLineDashOffset: -off }));
    ell(1700, 170, 150, 150, { fill: CAP, fillStyle: "solid" });
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4 + v * 0.08; line(1700 + 100 * Math.cos(a), 170 + 100 * Math.sin(a), 1700 + 145 * Math.cos(a), 170 + 145 * Math.sin(a), { stroke: CAP }); }
  } else if (name === "channel") {
    for (let i = 0; i < 5; i++) { const o = (v * 18 + i * 30) % 150; path(`M${1420 + i * 18} ${260 + o} q30 40 0 80`, { stroke: "#e8f6ff", strokeWidth: 5 }); }
    walker(860, 360, 1.0, [0, 20, 0, -20][v % 4] * 0.3, false);
    line(960, 520, 1140, 980, { strokeWidth: 8 }); path(`M1100 960 L1200 1000 L1160 1040 Z`, { fill: "#888", fillStyle: "solid" }); // hoe
  } else if (name === "hands") {
    // Kept inside the middle third, so the vertical cut keeps the hands and the reading.
    const dx = [0, 10, 0, -8][v % 4];
    path(`M${560 + dx} 1080 L${700 + dx} 700 C${730 + dx} 640 ${800 + dx} 640 ${830 + dx} 700 L${860 + dx} 780 L${760 + dx} 1080 Z`, { fill: SKIN, fillStyle: "solid" });
    line(810 + dx, 690, 980 + dx, 640, { strokeWidth: 14 }); rect(720 + dx, 660, 110, 40, { fill: CAP, fillStyle: "solid" });
    path(`M1380 1080 L1240 760 C1210 700 1150 700 1120 760 L1100 830 L1200 1080 Z`, { fill: SKIN, fillStyle: "solid" });
    rect(760, 190, 400, 230, { fill: "#263238", fillStyle: "solid" }); text(960, 325, ["2.4 kW", "2.3 kW", "2.4 kW", "2.5 kW"][v % 4], 78, "#9fe3b0");
    text(960, 392, "controller", 34, "#cfd8dc");
  } else if (name === "harvest") {
    walker(960 + v * 6, 300, 1.15, [0, 26, 0, -26][v % 4], true);
    ell(260, 180, 150, 150, { fill: CAP, fillStyle: "solid" });
  }
}

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const roughJs = fs.readFileSync(`${work}/rough.js`, "utf8");
  fs.mkdirSync(`${work}/png`, { recursive: true });
  for (const name of ["interview", "road", "panels", "paddy", "channel", "hands", "harvest"]) {
    const bg = fs.readFileSync(`${work}/bg/bg_${name}.jpg`).toString("base64");
    for (let v = 0; v < FRAMES; v++) {
      await p.setContent(`<html><body style="margin:0"><div style="position:relative;width:1920px;height:1080px;background:url(data:image/jpeg;base64,${bg}) center/cover"><svg id="s" width="1920" height="1080" style="position:absolute;inset:0"></svg></div></body></html>`);
      await p.addScriptTag({ content: roughJs });
      await p.evaluate(`(${drawScene.toString()})(${JSON.stringify(name)}, ${v})`);
      await p.screenshot({ path: `${work}/png/${name}_${String(v).padStart(2, "0")}.png` });
    }
  }
  await b.close();
})();
