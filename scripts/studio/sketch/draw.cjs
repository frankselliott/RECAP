/**
 * Hand-sketched scenes for the public sample film, drawn with rough.js (pencil-like strokes and
 * hatching) over real backgrounds. Every frame redraws the lines with a new seed, so they "boil" like
 * hand-drawn animation. The backgrounds are stills from openly licensed footage (credited on /sample);
 * every person in the film is drawn, none is photographed.
 *
 *   node scripts/studio/sketch/draw.cjs <work-dir> [scene,scene...]    (needs <work>/bg/bg_<scene>.jpg, from sketch/bg/, and <work>/rough.js; see sketch/bg/README.md)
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

  function person(cx, top, s, { mouth = 0, cap = true, shirt = SHIRT, hair = false, apron = false, vest = false } = {}) {
    if (hair) path(`M${cx - 80 * s} ${top + 200 * s} C${cx - 110 * s} ${top + 60 * s} ${cx - 50 * s} ${top + 25 * s} ${cx} ${top + 28 * s} C${cx + 50 * s} ${top + 25 * s} ${cx + 110 * s} ${top + 60 * s} ${cx + 80 * s} ${top + 200 * s} Z`, { fill: "#2b211c", fillStyle: "solid" });
    path(`M${cx - 175 * s} ${top + 560 * s} C${cx - 180 * s} ${top + 330 * s} ${cx - 120 * s} ${top + 250 * s} ${cx} ${top + 245 * s} C${cx + 120 * s} ${top + 250 * s} ${cx + 180 * s} ${top + 330 * s} ${cx + 175 * s} ${top + 560 * s}`, { fill: shirt, fillStyle: "hachure", hachureAngle: -50 });
    path(`M${cx - 45 * s} ${top + 250 * s} L${cx} ${top + 320 * s} L${cx + 45 * s} ${top + 250 * s}`, {});
    if (apron) path(`M${cx - 80 * s} ${top + 330 * s} L${cx + 80 * s} ${top + 330 * s} L${cx + 95 * s} ${top + 560 * s} L${cx - 95 * s} ${top + 560 * s} Z`, { fill: "#f6f3ec", fillStyle: "solid" });
    if (vest) { path(`M${cx - 140 * s} ${top + 330 * s} L${cx - 50 * s} ${top + 270 * s} L${cx - 60 * s} ${top + 560 * s} L${cx - 165 * s} ${top + 560 * s} Z`, { fill: "#f2c230", fillStyle: "solid" }); path(`M${cx + 140 * s} ${top + 330 * s} L${cx + 50 * s} ${top + 270 * s} L${cx + 60 * s} ${top + 560 * s} L${cx + 165 * s} ${top + 560 * s} Z`, { fill: "#f2c230", fillStyle: "solid" }); }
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
  // ---- Remakes of the held demo stories (scripts/studio/remake). Kept inside the middle third where they speak.
  const machine = (x, y, sc, needle) => {
    path(`M${x} ${y} L${x + 260 * sc} ${y} L${x + 260 * sc} ${y + 40 * sc} L${x + 60 * sc} ${y + 40 * sc} L${x + 60 * sc} ${y + 110 * sc} L${x} ${y + 110 * sc} Z`, { fill: "#e9e4da", fillStyle: "solid" });
    line(x + 230 * sc, y + 40 * sc, x + 230 * sc, y + (70 + needle * 18) * sc, { strokeWidth: 3 });
    rect(x - 40 * sc, y + 110 * sc, 360 * sc, 24 * sc, { fill: "#8a5a3a", fillStyle: "hachure", hachureGap: 7 });
  };
  const worker = (cx, top, sc, armUp) => {
    ell(cx, top, 70 * sc, 82 * sc, { fill: SKIN, fillStyle: "solid" });
    path(`M${cx - 70 * sc} ${top + 210 * sc} C${cx - 70 * sc} ${top + 90 * sc} ${cx + 70 * sc} ${top + 90 * sc} ${cx + 70 * sc} ${top + 210 * sc} Z`, { fill: "#6d8fb8", fillStyle: "hachure", hachureAngle: 40 });
    line(cx + 50 * sc, top + 120 * sc, cx + 120 * sc, top + (150 - armUp * 20) * sc, { strokeWidth: 6 });
  };
  const sun = (x, y, r) => { ell(x, y, r, r, { fill: CAP, fillStyle: "solid" }); for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4 + v * 0.08; line(x + 0.66 * r * Math.cos(a), y + 0.66 * r * Math.sin(a), x + 0.95 * r * Math.cos(a), y + 0.95 * r * Math.sin(a), { stroke: CAP }); } };
  const tick = (x, y, sc) => path(`M${x} ${y} l${30 * sc} ${30 * sc} l${60 * sc} ${-70 * sc}`, { stroke: "#1f9d55", strokeWidth: 9 });
  const panelRoof = (x, y, w, h) => { path(`M${x} ${y + h} L${x + w * 0.15} ${y} L${x + w * 0.85} ${y} L${x + w} ${y + h} Z`, { fill: "#2d3d6e", fillStyle: "cross-hatch", hachureGap: 14 }); };
  if (name === "f_interview") person(900, 250, 1.4, { mouth: wob, cap: false, hair: true, shirt: "#7a3e65" });
  if (name === "f_roof") { worker(700, 500, 0.8, wob); worker(860, 520, 0.8, 1 - wob); rect(780, 600, 150, 70, { fill: "#2d3d6e", fillStyle: "cross-hatch" }); }
  if (name === "f_floor") { for (const [i, x] of [[0, 560], [1, 1060]]) { machine(x, 640, 1.0, (v + i) % 2); worker(x + 120, 470, 1.0, (v + i) % 2); } }
  if (name === "f_sewing") { machine(560, 380, 2.6, v % 2); for (let i = 0; i < 4; i++) line(560 + i * 120 + ((v * 30) % 120), 760, 620 + i * 120 + ((v * 30) % 120), 760, { strokeWidth: 3, stroke: "#ffffff" }); }
  if (name === "f_aerial") { sun(1660, 150, 170); panelRoof(780, 700, 400, 150); for (let i = 0; i < 3; i++) path(`M${1560 - i * 60} ${260 + i * 50} Q${1350} ${450} ${1080 + i * 30} ${690}`, { strokeWidth: 3, stroke: "#ffe08a", strokeLineDash: [24, 18], strokeLineDashOffset: -v * 14 }); }
  if (name === "b_interview") { person(880, 250, 1.4, { mouth: wob, cap: false, hair: true, apron: true, shirt: "#b5534b" }); ell(1230, 860, 260, 60, { fill: "#c9a640", fillStyle: "zigzag" }); for (let i = 0; i < 3; i++) ell(1160 + i * 70, 840, 70, 36, { fill: "#d8913f", fillStyle: "solid" }); }
  if (name === "b_roof") { sun(1500, 170, 150); panelRoof(560, 760, 800, 320); }
  if (name === "b_establishing") { rect(820, 760, 300, 220, { fill: "#f0e6d2", fillStyle: "solid" }); rect(860, 820, 110, 90, { fill: v % 3 ? "#ffd36b" : "#ffc845", fillStyle: "solid" }); text(970, 795, "TIỆM BÁNH", 30, INK); panelRoof(800, 700, 340, 60); }
  if (name === "b_street") { const x = 780 + v * 22, y = 640; ell(x, y + 240, 130, 130, { strokeWidth: 9 }); ell(x + 170, y + 240, 130, 130, { strokeWidth: 9 }); path(`M${x} ${y + 240} L${x + 70} ${y + 140} L${x + 150} ${y + 140} L${x + 170} ${y + 240}`, { strokeWidth: 7 }); rect(x - 70, y + 60, 120, 90, { fill: "#c9a640", fillStyle: "zigzag" }); path(`M${x + 90} ${y + 125} L${x + 70} ${y - 10} L${x + 135} ${y - 10} L${x + 145} ${y + 125} Z`, { fill: "#b5534b", fillStyle: "hachure" }); ell(x + 105, y - 55, 85, 95, { fill: SKIN, fillStyle: "solid" }); path(`M${x + 60} ${y - 70} C${x + 65} ${y - 130} ${x + 145} ${y - 130} ${x + 150} ${y - 70} Z`, { fill: "#e04b4b", fillStyle: "cross-hatch" }); }
  if (name === "i_interview") person(800, 300, 1.35, { mouth: wob, vest: true, shirt: "#3f5d7a" });
  if (name === "i_checklist") { rect(700, 180, 520, 700, { fill: "#f4f1ea", fillStyle: "solid" }); rect(890, 150, 140, 60, { fill: "#8a8a8a", fillStyle: "solid" }); const items = ["rails", "cables", "connectors", "earth", "inverter"]; items.forEach((t, i) => { rect(750, 260 + i * 120, 60, 60, {}); text(980, 305 + i * 120, t, 44, INK); if (i <= Math.floor(v / 2)) tick(752, 280 + i * 120, 0.8); }); }
  if (name === "i_aerial") { [[620, 560], [960, 760], [1260, 520]].forEach(([x, y], i) => { rect(x - 60, y - 40, 120, 80, { fill: "#2d3d6e", fillStyle: "cross-hatch" }); if (v % 4 > i % 4 || v > 6) tick(x - 30, y - 90, 0.9); }); }
  if (name === "i_array") { sun(1640, 170, 160); rect(760, 300, 400, 200, { fill: "#f4f1ea", fillStyle: "solid" }); text(960, 390, "checked", 64, INK); tick(1010, 420, 1.0 + (v % 3) * 0.05); }
  if (name === "i_connector") { const gap = Math.max(0, 160 - v * 26); rect(560, 480, 300, 120, { fill: "#222", fillStyle: "solid" }); rect(860, 515, 40, 50, { fill: "#888", fillStyle: "solid" }); rect(1060 + gap, 480, 300, 120, { fill: "#222", fillStyle: "solid" }); line(860, 540, 860 - 0, 540, {}); if (!gap) text(960, 420, "click", 72, "#ffffff"); line(400, 540, 560, 540, { strokeWidth: 10 }); line(1360 + gap, 540, 1520 + gap, 540, { strokeWidth: 10 }); }
}

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
  const roughJs = fs.readFileSync(`${work}/rough.js`, "utf8");
  fs.mkdirSync(`${work}/png`, { recursive: true });
  const scenes = process.argv[3] ? process.argv[3].split(",") : ["interview", "road", "panels", "paddy", "channel", "hands", "harvest"];
  for (const name of scenes) {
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
