/**
 * Written story and social copy for the publication package, built only from
 * approved material: the approved brief's summary, the verbatim lines used in
 * the approved film (with the speaker's agreed name), the film's call to
 * action, the association's website, and a figure only if an editor confirmed
 * it with its source. Nothing is paraphrased into a quote, and no outcome is
 * added. These are drafts for the association's own editor and voice.
 */

export interface WriteupInput {
  title: string;
  associationName: string;
  summary: string;
  lines: Array<{ text: string; speaker?: string; role?: string; purpose: string }>;
  callToAction: { title: string; subtitle?: string };
  website?: string;
  illustrative: boolean;
  confirmedImpact?: { value: string; description: string; sourcePeriod: string };
}

const quote = (t: string) => `“${t.trim().replace(/^["“]|["”]$/g, "")}”`;
const who = (l: WriteupInput["lines"][number]) => (l.speaker ? `${l.speaker}${l.role ? `, ${l.role}` : ""}` : "the speaker (name to be added)");
const ORDER = ["opening", "context", "challenge", "evidence", "explanation", "outcome", "practical-advice"];

/** The line best suited to stand alone: advice or outcome first, then whatever opens the film. */
export function keyLine(lines: WriteupInput["lines"]): WriteupInput["lines"][number] | undefined {
  const named = lines.filter((l) => l.text.length <= 220);
  const pref = ["practical-advice", "outcome", "challenge", "opening"];
  return [...named].sort((a, b) => (pref.indexOf(a.purpose) + 99 * Number(pref.indexOf(a.purpose) < 0)) - (pref.indexOf(b.purpose) + 99 * Number(pref.indexOf(b.purpose) < 0)))[0];
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const sameText = (a: string, b: string) => !!a && !!b && norm(a) === norm(b);
const firstSentence = (s: string) => (s.trim().match(/^.+?[.!?](\s|$)/)?.[0] ?? s.trim()).trim();

export function writtenStory(i: WriteupInput): string {
  const lines = [...i.lines];
  const first = lines[0];
  const body: string[] = [];
  for (const [k, l] of lines.entries()) {
    // Attribution goes before the quote so the speaker's own punctuation is never altered.
    const named = k === 0 || l.speaker !== lines[k - 1]?.speaker;
    body.push(named ? `${cap(who(l))} said: ${quote(l.text)}` : quote(l.text));
  }
  return [
    `# ${i.title}`,
    "",
    i.illustrative ? "_Illustrative demonstration. Not a real story._\n" : "",
    `_Draft for ${i.associationName}'s editor. Quotes are word for word as transcribed: check each against the film before publishing, and edit the linking text into the association's own voice._`,
    "",
    i.summary.trim(),
    "",
    ...(first ? body.map((b) => `${b}\n`) : ["(No quotes in the approved film.)\n"]),
    i.confirmedImpact ? `${i.confirmedImpact.value} ${i.confirmedImpact.description} (${i.confirmedImpact.sourcePeriod}).\n` : "",
    `**${i.callToAction.title}**${i.callToAction.subtitle ? ` ${i.callToAction.subtitle}` : ""}${i.website ? `\n${i.website}` : ""}`,
    "",
  ].filter((l, k, a) => !(l === "" && a[k - 1] === "")).join("\n");
}

export interface SocialPost {
  label: string;
  text: string;
  chars: number;
}

export function socialCopy(i: WriteupInput): SocialPost[] {
  const k = keyLine(i.lines);
  const cta = [i.callToAction.title, i.callToAction.subtitle].filter(Boolean).join(" ");
  const tag = i.illustrative ? "\n\n[Illustrative demonstration]" : "";
  const posts: Array<Omit<SocialPost, "chars">> = [];
  if (k) posts.push({ label: "Quote post (with the vertical film or a quote card)", text: `${quote(k.text)}\n— ${who(k)}\n\n${cta}${i.website ? `\n${i.website}` : ""}${tag}` });
  // A short post says what happened in a sentence, then one short quote, then the call to action (once).
  const lead = firstSentence(i.summary) || i.title;
  const shortQuote = i.lines.find((l) => l.text.length <= 120 && l !== k) ?? (k && k.text.length <= 140 ? k : undefined);
  const ctaLine = sameText(cta, i.title) || sameText(cta, lead) ? "" : cta;
  posts.push({ label: "Short post (with the film)", text: [lead, shortQuote ? `${quote(shortQuote.text)} (${who(shortQuote)})` : "", [ctaLine, i.website].filter(Boolean).join("\n")].filter(Boolean).join("\n\n") + tag });
  const second = i.lines.find((l) => l !== k && l.text.length <= 220);
  posts.push({
    label: "Longer post (LinkedIn or website teaser)",
    text: [i.summary.trim(), k ? `${quote(k.text)} (${who(k)})` : "", second ? `${quote(second.text)}` : "", i.confirmedImpact ? `${i.confirmedImpact.value} ${i.confirmedImpact.description} (${i.confirmedImpact.sourcePeriod}).` : "", `${cta}${i.website ? `\n${i.website}` : ""}`].filter(Boolean).join("\n\n") + tag,
  });
  return posts.map((p) => ({ ...p, chars: [...p.text].length }));
}

export function socialCopyMarkdown(i: WriteupInput): string {
  return [
    `# Social copy: ${i.title}`,
    "",
    `_Drafts for ${i.associationName} to post from its own accounts. Nothing is posted automatically. Quotes are verbatim as transcribed; no figures or outcomes have been added._`,
    "",
    ...socialCopy(i).flatMap((p) => [`## ${p.label} (${p.chars} characters)`, "", p.text, ""]),
  ].join("\n");
}

export const sortByPurpose = <T extends { purpose: string }>(xs: T[]) => [...xs].sort((a, b) => ORDER.indexOf(a.purpose) - ORDER.indexOf(b.purpose));

/**
 * Draft media release, built from the same approved material as the written story.
 * Quotes are verbatim; the date, city and media contact are left for the association
 * to fill, because Story Studio does not know them and must not invent them.
 */
export function mediaRelease(i: WriteupInput): string {
  const k = keyLine(i.lines);
  const rest = i.lines.filter((l) => l !== k && l.text.length <= 320).slice(0, 2);
  return [
    "# MEDIA RELEASE (DRAFT)",
    "",
    i.illustrative ? "_Illustrative demonstration. Not a real release and not for distribution._\n" : "",
    `_Draft for ${i.associationName}'s communications lead. Quotes are word for word as transcribed: check each against the film. Nothing has been sent._`,
    "",
    `## ${i.title}`,
    "",
    `**[City], [date]**: ${i.summary.trim()}`,
    "",
    k ? `${cap(who(k))} said: ${quote(k.text)}` : "(No quotes in the approved film yet.)",
    "",
    ...rest.flatMap((l) => [`${l.speaker && l.speaker === k?.speaker ? cap(l.speaker.split(" ")[0] ?? "") + " added" : cap(who(l)) + " said"}: ${quote(l.text)}`, ""]),
    i.confirmedImpact ? `${i.confirmedImpact.value} ${i.confirmedImpact.description} (${i.confirmedImpact.sourcePeriod}).\n` : "",
    "The full film is available to media on request.",
    "",
    "**Ends**",
    "",
    `### About ${i.associationName}`,
    "[Two sentences on the organisation, in its own words.]",
    i.website ? i.website : "",
    "",
    "### Media contact",
    "[Name, role, phone, email]",
    "",
  ].filter((l, n, a) => !(l === "" && a[n - 1] === "")).join("\n");
}
