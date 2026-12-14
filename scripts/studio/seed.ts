/**
 * Local demonstration seed for Story Studio (Gate 3+).
 *
 * Everything created here is ILLUSTRATIVE: fictional associations, a neutral
 * demonstration brand and no real people. Never run this against production.
 *
 *   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npx tsx scripts/studio/seed.ts
 */
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { TemplateBriefGenerator, type StoryRequest } from "@studio/core";

export const DEMO_EDITOR = { email: "editor@example.test", password: "demo-password-change-me" };
/** One reviewer per demo association (slug → email). Local demo accounts only. */
export const reviewerEmail = (slug: string) => `reviewer+${slug}@example.test`;

export interface DemoAssociation {
  slug: string;
  name: string;
  country: string;
  website: string;
  cta: { headline: string; action: string };
  brand: { primary: string; accent: string; text: string; background: string; heading: string; body: string; logo: string; lowerThird: "bar" | "minimal"; captions: "boxed" | "outline" };
}

/**
 * Two fictional associations with deliberately different identities. Names, colours and
 * websites come from the Canva integration supplement's fictional brands; the websites use
 * the reserved example.org domain.
 */
export const DEMO_ASSOCIATIONS: DemoAssociation[] = [
  {
    slug: "coastal-renewables-network",
    name: "Coastal Renewables Network (fictional)",
    country: "Illustrative country A",
    website: "coastal-renewables.example.org",
    cta: { headline: "Planning rooftop solar?", action: "Ask us for the finance checklist" },
    brand: { primary: "#113D4B", accent: "#D6F269", text: "#FFFFFF", background: "#0B262F", heading: "DejaVu Sans", body: "DejaVu Sans", logo: "logo.png", lowerThird: "bar", captions: "boxed" },
  },
  {
    slug: "regional-clean-power-alliance",
    name: "Regional Clean Power Alliance (fictional)",
    country: "Illustrative country B",
    website: "regional-clean-power.example.org",
    cta: { headline: "Planning battery storage?", action: "Ask us about the connection process" },
    brand: { primary: "#542C56", accent: "#F0A549", text: "#FFFFFF", background: "#2A1A2B", heading: "Caladea", body: "Carlito", logo: "logo-b.png", lowerThird: "minimal", captions: "outline" },
  },
];

export function admin(): SupabaseClient {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY (or the legacy SUPABASE_SERVICE_ROLE_KEY) is not set");
  if (!/127\.0\.0\.1|localhost/.test(url) && process.env.ALLOW_REMOTE_SEED !== "yes") throw new Error(`Refusing to seed a non-local Supabase (${url}). Set ALLOW_REMOTE_SEED=yes for a disposable demo project.`);
  return createClient(url, key, { auth: { persistSession: false } });
}

const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (r.error || r.data == null) throw new Error(`${what}: ${r.error?.message ?? "no data"}`);
  return r.data;
};

async function ensureUser(sb: SupabaseClient, email: string): Promise<string> {
  const list = await sb.auth.admin.listUsers();
  const found = list.data?.users.find((u) => u.email === email);
  return found?.id ?? must(await sb.auth.admin.createUser({ email, password: DEMO_EDITOR.password, email_confirm: true }), `create ${email}`).user!.id;
}

/** An association_reviewer account that can see and approve only this association's stories. */
export async function ensureReviewer(sb: SupabaseClient, slug: string, assocId: string): Promise<string> {
  const id = await ensureUser(sb, reviewerEmail(slug));
  await sb.from("memberships").upsert({ user_id: id, association_id: assocId, roles: ["association_reviewer"] }, { onConflict: "user_id,association_id" });
  return id;
}

export async function ensureEditor(sb: SupabaseClient): Promise<string> {
  const id = await ensureUser(sb, DEMO_EDITOR.email);
  // A null association_id is not covered by the table's unique constraint: check, then insert.
  const rows = must(await sb.from("memberships").select("user_id").eq("user_id", id).is("association_id", null), "memberships");
  if (rows.length === 0) await sb.from("memberships").insert({ user_id: id, association_id: null, roles: ["recap_editor"] });
  return id;
}

export async function ensureAssociation(sb: SupabaseClient, a: DemoAssociation, editorId: string, fixturesDir: string): Promise<string> {
  const existing = await sb.from("associations").select("id").eq("slug", a.slug).maybeSingle();
  const id = existing.data?.id ?? must(await sb.from("associations").insert({ slug: a.slug, name: a.name, country: a.country, illustrative: true, default_language: "en", website: a.website, cta_headline: a.cta.headline, cta_action: a.cta.action }).select("id").single(), "association").id;
  await sb.from("associations").update({ website: a.website, cta_headline: a.cta.headline, cta_action: a.cta.action }).eq("id", id);
  // The placeholder logo comes from `npm run fixtures`; without it the brand simply has no logo.
  const logoFile = await readFile(resolve(fixturesDir, a.brand.logo)).catch(() => null);
  const logoPath = logoFile ? `${id}/brand/${a.brand.logo}` : undefined;
  if (logoFile && logoPath) await sb.storage.from("media").upload(logoPath, logoFile, { contentType: "image/png", upsert: true });
  const have = await sb.from("brand_profiles").select("id").eq("association_id", id).limit(1);
  if (!have.data?.length) {
    const profile = {
      id: `brand-${a.slug}`,
      version: 1,
      associationId: id,
      displayName: a.name,
      colours: { primary: a.brand.primary, accent: a.brand.accent, text: a.brand.text, background: a.brand.background },
      typography: { headingFont: a.brand.heading, bodyFont: a.brand.body },
      ...(logoPath ? { logoPath } : {}),
      lowerThird: { style: a.brand.lowerThird, position: a.brand.lowerThird === "bar" ? "bottom-left" : "bottom-center" },
      captions: { style: a.brand.captions, maxCharsPerLine: 38, maxLines: 2 },
      endCard: { durationSec: 3, showLogo: true },
      approvedTerminology: {},
      confirmedBy: "demo seed (illustrative brand)",
    };
    must(await sb.from("brand_profiles").insert({ association_id: id, version: 1, profile, confirmed_by: editorId, confirmed_at: new Date().toISOString() }).select("id").single(), "brand profile");
  }
  return id;
}

export interface DemoStory { storyId: string; token: string; linkId: string; requirements: { id: string; key: string; shot_type: string; status: string }[] }

/** Create a story with an approved template brief and a fresh contributor link. */
export async function createDemoStory(sb: SupabaseClient, assocId: string, editorId: string, over: Partial<StoryRequest> = {}, linkTtlDays = 21, title = "Illustrative member story"): Promise<DemoStory> {
  const assoc = must(await sb.from("associations").select("name, illustrative").eq("id", assocId).single(), "association");
  const req: StoryRequest = {
    associationId: assocId,
    associationName: assoc.name,
    format: "member-story",
    captureMethod: "guided-phone",
    whatIsHappening: "Illustrative: a member company explains how it installed rooftop solar on a factory.",
    audience: "Other association members",
    desiredOutcome: "Members see a practical example they could follow",
    targetDate: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
    ...over,
  };
  const { brief } = await new TemplateBriefGenerator().generate(req);
  const story = must(await sb.from("stories").insert({ association_id: assocId, title, format: req.format, entry_point: "association-proposed", capture_method: req.captureMethod, request: req, illustrative: assoc.illustrative, created_by: editorId, status: "brief-approved" }).select("id").single(), "story");
  const b = must(await sb.from("briefs").insert({ story_id: story.id, version: 1, content: brief, generator: "template", approved_by: editorId, approved_at: new Date().toISOString() }).select("id").single(), "brief");
  const requirements = must(
    await sb.from("shot_requirements").insert(brief.shots.map((s, i) => ({ story_id: story.id, brief_id: b.id, key: s.id, shot_type: s.shotType, status: s.status, what_to_film: s.whatToFilm, editorial_purpose: s.editorialPurpose, supports_question_ids: s.supportsQuestionIds, position: i }))).select("id, key, shot_type, status"),
    "requirements",
  );
  const token = randomBytes(32).toString("base64url");
  const link = must(await sb.from("contributor_links").insert({ story_id: story.id, token_hash: createHash("sha256").update(token).digest("hex"), label: "Demo contributor", expires_at: new Date(Date.now() + linkTtlDays * 86400_000).toISOString(), created_by: editorId }).select("id").single(), "link");
  await sb.from("stories").update({ status: "capturing" }).eq("id", story.id);
  return { storyId: story.id, token, linkId: link.id, requirements };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const sb = admin();
  const fixtures = resolve(process.env.FIXTURES_DIR ?? "fixtures/media");
  const editor = await ensureEditor(sb);
  const ids = [];
  for (const a of DEMO_ASSOCIATIONS) {
    const id = await ensureAssociation(sb, a, editor, fixtures);
    await ensureReviewer(sb, a.slug, id);
    ids.push(id);
  }
  const s = await createDemoStory(sb, ids[0]!, editor);
  const app = process.env.APP_URL ?? "http://localhost:3000";
  console.log(`Editor sign-in: ${DEMO_EDITOR.email} / ${DEMO_EDITOR.password} (local only)`);
  for (const a of DEMO_ASSOCIATIONS) console.log(`Association reviewer (${a.name}): ${reviewerEmail(a.slug)} / same password`);
  console.log(`Illustrative story: ${app}/stories/${s.storyId}`);
  console.log(`Contributor link:   ${app}/c/${s.token}`);
}
