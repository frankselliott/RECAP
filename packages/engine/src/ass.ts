import type { BrandProfile, Caption, Edl, Graphic } from "./schema.js";

/** #RRGGBB + alpha (0 opaque..255 transparent) -> ASS &HAABBGGRR */
export function assColour(hex: string, alpha = 0): string {
  const r = hex.slice(1, 3);
  const g = hex.slice(3, 5);
  const b = hex.slice(5, 7);
  const a = alpha.toString(16).padStart(2, "0");
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

export function assTime(sec: number): string {
  const cs = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
}

/** Make untrusted text inert inside an ASS dialogue line. */
export function assText(raw: string): string {
  return raw
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "")
    .replace(/\\/g, "⧵") // reverse solidus operator: looks like a backslash, cannot start an override
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/\r?\n/g, " ")
    .trim();
}

/**
 * Split text into at most `maxLines` lines of roughly equal length, breaking on
 * spaces. Grapheme-unaware scripts are fine: we only break at whitespace.
 */
export function wrapBalanced(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const total = words.join(" ").length;
  const lines = Math.min(maxLines, Math.max(1, Math.ceil(total / maxChars)));
  if (lines === 1) return [words.join(" ")];
  const target = total / lines;
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && next.length > target && out.length < lines - 1) {
      out.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function fontFor(brand: BrandProfile, text: string, kind: "heading" | "body"): string {
  const base = kind === "heading" ? brand.typography.headingFont : brand.typography.bodyFont;
  // Non-Latin scripts fall back to the configured script font when the brand font lacks them.
  if (brand.typography.scriptFallbackFont && /[^\u0000-ɏ -⁯₠-⃏]/.test(text)) {
    return brand.typography.scriptFallbackFont;
  }
  return base;
}

export function buildAss(edl: Edl): string {
  const { width: W, height: H } = edl.output;
  const b = edl.brand;
  const portrait = H > W;
  const unit = portrait ? W : H; // scale type against the short edge
  const capSize = Math.round(unit * (portrait ? 0.052 : 0.045));
  const ltName = Math.round(unit * (portrait ? 0.05 : 0.044));
  const ltRole = Math.round(unit * (portrait ? 0.036 : 0.031));
  const endTitle = Math.round(unit * (portrait ? 0.07 : 0.06));
  const endSub = Math.round(unit * (portrait ? 0.04 : 0.034));
  const small = Math.round(unit * 0.026);
  const marginX = Math.round(W * 0.06);
  const capMarginV = Math.round(H * (portrait ? 0.14 : 0.07));
  const ltMarginV = Math.round(H * (portrait ? 0.28 : 0.24));

  const boxed = b.captions.style === "boxed";
  const c = b.colours;
  // Style: Name, Fontname, Fontsize, Primary, Secondary, Outline, Back, Bold, Italic, Underline, StrikeOut,
  // ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
  const style = (
    name: string,
    font: string,
    size: number,
    primary: string,
    outlineCol: string,
    back: string,
    bold: boolean,
    borderStyle: 1 | 3,
    outline: number,
    align: number,
    ml: number,
    mr: number,
    mv: number,
  ) =>
    `Style: ${name},${font},${size},${primary},${primary},${outlineCol},${back},${bold ? -1 : 0},0,0,0,100,100,0,0,${borderStyle},${outline},0,${align},${ml},${mr},${mv},1`;

  const lines: string[] = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "YCbCr Matrix: TV.709",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    boxed
      ? style("Caption", b.typography.bodyFont, capSize, assColour("#FFFFFF"), assColour("#000000", 0x60), assColour("#000000", 0x60), false, 3, Math.round(capSize * 0.28), 2, marginX, marginX, capMarginV)
      : style("Caption", b.typography.bodyFont, capSize, assColour("#FFFFFF"), assColour("#000000", 0x20), assColour("#000000", 0xff), false, 1, Math.max(2, Math.round(capSize * 0.07)), 2, marginX, marginX, capMarginV),
    b.lowerThird.style === "bar"
      ? style("LTName", b.typography.headingFont, ltName, assColour(c.text), assColour(c.primary), assColour(c.primary), true, 3, Math.round(ltName * 0.3), b.lowerThird.position === "bottom-left" ? 1 : 2, marginX, marginX, ltMarginV + Math.round(ltRole * 1.9))
      : style("LTName", b.typography.headingFont, ltName, assColour("#FFFFFF"), assColour("#000000", 0x40), assColour("#000000", 0xff), true, 1, 2, b.lowerThird.position === "bottom-left" ? 1 : 2, marginX, marginX, ltMarginV + Math.round(ltRole * 1.6)),
    b.lowerThird.style === "bar"
      ? style("LTRole", b.typography.bodyFont, ltRole, assColour(c.primary), assColour(c.accent), assColour(c.accent), false, 3, Math.round(ltRole * 0.3), b.lowerThird.position === "bottom-left" ? 1 : 2, marginX, marginX, ltMarginV)
      : style("LTRole", b.typography.bodyFont, ltRole, assColour(c.accent), assColour("#000000", 0x40), assColour("#000000", 0xff), false, 1, 2, b.lowerThird.position === "bottom-left" ? 1 : 2, marginX, marginX, ltMarginV),
    style("EndTitle", b.typography.headingFont, endTitle, assColour(c.text), assColour(c.background), assColour(c.background, 0xff), true, 1, 0, 5, marginX, marginX, 0),
    style("EndSub", b.typography.bodyFont, endSub, assColour(c.accent), assColour(c.background), assColour(c.background, 0xff), false, 1, 0, 5, marginX, marginX, 0),
    style("Disclosure", b.typography.bodyFont, small, assColour("#FFFFFF", 0x30), assColour("#000000", 0x60), assColour("#000000", 0xff), false, 1, 1, 7, Math.round(W * 0.03), Math.round(W * 0.03), Math.round(H * 0.03)),
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const ev = (layer: number, start: number, end: number, styleName: string, text: string, font?: string) => {
    const fn = font ? `{\\fn${font}}` : "";
    lines.push(`Dialogue: ${layer},${assTime(start)},${assTime(end)},${styleName},,0,0,0,,${fn}${text}`);
  };

  edl.captions.forEach((cap: Caption) => {
    const wrapped = wrapBalanced(assText(cap.text), b.captions.maxCharsPerLine, b.captions.maxLines).join("\\N");
    ev(0, cap.start, cap.end, "Caption", wrapped, fontFor(b, cap.text, "body"));
  });

  edl.graphics.forEach((g: Graphic) => {
    const fade = "{\\fad(250,250)}";
    if (g.kind === "lower-third") {
      ev(1, g.start, g.end, "LTName", fade + assText(g.primaryText), fontFor(b, g.primaryText, "heading"));
      if (g.secondaryText) ev(1, g.start, g.end, "LTRole", fade + assText(g.secondaryText), fontFor(b, g.secondaryText, "body"));
    } else if (g.kind === "end-card-text" || g.kind === "title") {
      // Titles wrap to the frame: long titles never run off the edges of the vertical film.
      const title = wrapBalanced(assText(g.primaryText), portrait ? 18 : 34, 4);
      const yOffset = Math.round(H * 0.03) + Math.round((endTitle * 1.15 * title.length) / 2);
      ev(2, g.start, g.end, "EndTitle", `{\\fad(300,0)\\pos(${W / 2},${H / 2 - (g.secondaryText ? yOffset : 0)})}` + title.join("\\N"), fontFor(b, g.primaryText, "heading"));
      if (g.secondaryText) {
        const sub = wrapBalanced(assText(g.secondaryText), portrait ? 28 : 48, 3).join("\\N");
        ev(2, g.start, g.end, "EndSub", `{\\fad(300,0)\\pos(${W / 2},${H / 2 + yOffset})}` + sub, fontFor(b, g.secondaryText, "body"));
      }
    } else if (g.kind === "disclosure") {
      ev(3, g.start, g.end, "Disclosure", assText(g.primaryText), fontFor(b, g.primaryText, "body"));
    }
  });

  return lines.join("\n") + "\n";
}

/** SubRip export for the publication package (original language unless translated). */
export function buildSrt(captions: Caption[]): string {
  const t = (s: number) => {
    const ms = Math.max(0, Math.round(s * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const sec = Math.floor((ms % 60000) / 1000);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")},${String(ms % 1000).padStart(3, "0")}`;
  };
  return [...captions]
    .sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\n${t(c.start)} --> ${t(c.end)}\n${c.text}\n`)
    .join("\n");
}
