import { refuseInOpenDemo } from "@/lib/open-demo";
import { store } from "@/lib/storage";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { canvaStatus } from "@studio/core";
import { BrandProfileSchema, loadCanvaRegistry, type BrandProfile } from "@studio/engine";
import { canvaServerEnv } from "@/lib/canva";
import { SubmitButton } from "@/components/submit-button";
import { actorFor, signed } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";

/** Fonts installed in the worker image (apps/worker/Dockerfile). Anything else would silently fall back. */
const FONTS = ["Inter", "DejaVu Sans", "Noto Sans", "Caladea", "Carlito"];
const HEX = /^#[0-9a-fA-F]{6}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGO_MAX = 2 * 1024 * 1024;

async function saveDetails(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const id = String(form.get("id"));
  refuseInOpenDemo(`/settings/associations/${id}`, "open-demo");
  if (!(await actorFor(user)).recapEditor) redirect(`/settings/associations/${id}?error=permission`);
  const text = (k: string, max = 300) => String(form.get(k) ?? "").trim().slice(0, max) || null;
  const emails = String(form.get("reviewer_emails") ?? "").split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (emails.some((e) => !EMAIL.test(e))) redirect(`/settings/associations/${id}?error=emails`);
  const currency = String(form.get("default_currency") ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) redirect(`/settings/associations/${id}?error=currency`);
  const name = text("name", 120);
  if (!name) redirect(`/settings/associations/${id}?error=name`);
  // Row-level security allows this update for RECAP editors only.
  const { error } = await sb
    .from("associations")
    .update({ name, country: text("country", 80), website: text("website", 200), cta_headline: text("cta_headline", 80), cta_action: text("cta_action", 120), production_notes: text("production_notes", 2000), default_currency: currency, reviewer_emails: [...new Set(emails)] })
    .eq("id", id);
  redirect(`/settings/associations/${id}?${error ? "error=save" : "saved=details"}`);
}

async function saveBrand(form: FormData) {
  "use server";
  const { sb, user } = await requireUser();
  const id = String(form.get("id"));
  refuseInOpenDemo(`/settings/associations/${id}`, "open-demo");
  if (!(await actorFor(user)).recapEditor) redirect(`/settings/associations/${id}?error=permission`);
  const { data: cur } = await sb.from("brand_profiles").select("profile, version").eq("association_id", id).order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: assoc } = await sb.from("associations").select("name").eq("id", id).single();
  if (!assoc) notFound();
  const prev = (cur?.profile ?? null) as BrandProfile | null;
  const colour = (k: string) => String(form.get(k) ?? "");
  const colours = { primary: colour("primary"), accent: colour("accent"), text: colour("text"), background: colour("background") };
  if (Object.values(colours).some((c) => !HEX.test(c))) redirect(`/settings/associations/${id}?error=colour`);
  const headingFont = String(form.get("headingFont")), bodyFont = String(form.get("bodyFont"));
  if (!FONTS.includes(headingFont) || !FONTS.includes(bodyFont)) redirect(`/settings/associations/${id}?error=font`);
  const version = (cur?.version ?? 0) + 1;

  let logoPath = prev?.logoPath;
  const logo = form.get("logo");
  if (logo instanceof File && logo.size > 0) {
    const bytes = Buffer.from(await logo.arrayBuffer());
    const isPng = bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (!isPng || bytes.length > LOGO_MAX) redirect(`/settings/associations/${id}?error=logo`);
    logoPath = `${id}/brand/logo-v${version}.png`;
    const up = await store().put(logoPath, bytes, "image/png").then(() => null, (e: unknown) => e);
    if (up) redirect(`/settings/associations/${id}?error=logo`);
  }
  if (form.get("removeLogo") === "on") logoPath = undefined;

  const parsed = BrandProfileSchema.safeParse({
    ...(prev ?? { lowerThird: { style: "bar", position: "bottom-left" }, captions: { style: "boxed", maxCharsPerLine: 38, maxLines: 2 }, endCard: { durationSec: 3, showLogo: true }, approvedTerminology: {} }),
    id: prev?.id ?? `brand-${id}`,
    version,
    associationId: id,
    displayName: assoc.name,
    colours,
    typography: { ...(prev?.typography ?? {}), headingFont, bodyFont },
    logoPath,
    confirmedBy: user.email ?? user.id,
  });
  if (!parsed.success) redirect(`/settings/associations/${id}?error=brand`);
  if (!parsed.data.logoPath) delete (parsed.data as Partial<BrandProfile>).logoPath;
  // A new version each time: past films keep the brand they were made with.
  const { error } = await sb.from("brand_profiles").insert({ association_id: id, version, profile: parsed.data, confirmed_by: user.id, confirmed_at: new Date().toISOString() });
  redirect(`/settings/associations/${id}?${error ? "error=save" : "saved=brand"}`);
}

const MESSAGES: Record<string, string> = {
  permission: "Only RECAP editors can change association settings.",
  "open-demo": "Settings can't be changed in the open demo.",
  emails: "One of the reviewer emails doesn't look like an email address.",
  currency: "Use a three-letter currency code, such as AUD.",
  name: "The association needs a name.",
  colour: "Colours must be six-digit hex codes, such as #113D4B.",
  font: "Choose one of the listed fonts.",
  logo: "The logo must be a PNG file under 2 MB.",
  brand: "That brand couldn't be saved. Check the values and try again.",
  save: "That couldn't be saved. Try again.",
};

const field = "mt-1 w-full rounded border border-line bg-card px-3 py-2 text-ink";
const box = "border-t-2 border-ink pt-4";

export default async function AssociationSettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  const { sb, user } = await requireUser();
  const { data: a } = await sb.from("associations").select("*").eq("id", id).maybeSingle();
  if (!a) notFound();
  const actor = await actorFor(user);
  const canEdit = actor.recapEditor;
  const { data: brandRow } = await sb.from("brand_profiles").select("profile, version, confirmed_at").eq("association_id", id).order("version", { ascending: false }).limit(1).maybeSingle();
  const brand = (brandRow?.profile ?? null) as BrandProfile | null;
  const logoUrl = brand?.logoPath ? (await signed([brand.logoPath]))[brand.logoPath] : undefined;
  // Reviewer accounts: people who can approve for this association in the app.
  const { data: rev } = canEdit ? await adminClient().from("memberships").select("user_id, roles").eq("association_id", id) : { data: [] };
  const reviewerAccounts = await Promise.all(((rev ?? []) as { user_id: string; roles: string[] }[]).filter((r) => r.roles.includes("association_reviewer")).map(async (r) => (await adminClient().auth.admin.getUserById(r.user_id)).data.user?.email ?? r.user_id));
  const canva = await canvaStatus(adminClient(), canvaServerEnv());
  const hasVariants = !!(await loadCanvaRegistry()).associations[a.slug];
  const canvaLine =
    canva.state !== "connected" ? "Canva: not connected yet. Social cards are made without it; films are unaffected." : hasVariants ? "Canva: connected, using this association's own card designs." : "Canva: connected, but this association has no card designs yet, so its cards are made without Canva.";
  const c = brand?.colours ?? { primary: "#113D4B", accent: "#E0A030", text: "#1A1A1A", background: "#FFFFFF" };

  return (
    <main className="max-w-3xl space-y-6">
      <div>
        <Link href="/settings/associations" className="text-sm underline">All associations</Link>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">{a.name}</h1>
        {a.illustrative && <p className="mt-2 inline-block rounded bg-ochre-soft px-2 py-0.5 text-xs">Illustrative: public facts only, not reviewed or endorsed by this organisation</p>}
      </div>
      <p className="text-sm text-ink-soft" data-testid="canva-line">{canvaLine}{canEdit && <> <Link href="/settings/canva" className="underline">Canva settings</Link></>}</p>
      {error && <p role="alert" className="rounded bg-alert-soft p-3 text-sm">{MESSAGES[error] ?? MESSAGES.save}</p>}
      {saved && <p role="status" className="rounded bg-ok-soft p-3 text-sm">{saved === "brand" ? `Brand saved as version ${brandRow?.version}. New films use it; earlier films keep their brand.` : "Saved."}</p>}
      {!canEdit && <p className="rounded bg-ochre-soft p-3 text-sm">You can view these settings. Ask a RECAP editor to change them.</p>}

      <form action={saveDetails} className={box}>
        <input type="hidden" name="id" value={id} />
        <h2 className="text-xl font-bold tracking-tight">Details and call to action</h2>
        <fieldset disabled={!canEdit} className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">Name<input name="name" required defaultValue={a.name} className={field} /></label>
          <label className="block text-sm font-medium">Country<input name="country" defaultValue={a.country ?? ""} className={field} /></label>
          <label className="block text-sm font-medium sm:col-span-2">Website<input name="website" defaultValue={a.website ?? ""} placeholder="example.org" className={field} />
            <span className="mt-1 block text-xs font-normal text-ink-soft">Shown on the end card and in the social write-ups.</span></label>
          <label className="block text-sm font-medium">Call to action headline<input name="cta_headline" maxLength={80} defaultValue={a.cta_headline ?? ""} placeholder="Join the network" className={field} /></label>
          <label className="block text-sm font-medium">Call to action<input name="cta_action" maxLength={120} defaultValue={a.cta_action ?? ""} placeholder="Visit example.org/join" className={field} />
            <span className="mt-1 block text-xs font-normal text-ink-soft">Used word for word on the film's end card.</span></label>
          <label className="block text-sm font-medium">Default currency<input name="default_currency" required pattern="[A-Za-z]{3}" maxLength={3} defaultValue={a.default_currency ?? "AUD"} className={`${field} uppercase`} />
            <span className="mt-1 block text-xs font-normal text-ink-soft">Three-letter code. New stories start with it; each story can change it.</span></label>
          <label className="block text-sm font-medium sm:col-span-2">Reviewer emails<textarea name="reviewer_emails" rows={2} defaultValue={(a.reviewer_emails ?? []).join("\n")} className={field} />
            <span className="mt-1 block text-xs font-normal text-ink-soft">One per line. The people to contact when a first cut is ready for the association's own review. When a film is ready, the review page offers to email them and record their answer.</span></label>
          <label className="block text-sm font-medium sm:col-span-2">Production notes<textarea name="production_notes" rows={3} defaultValue={a.production_notes ?? ""} className={field} />
            <span className="mt-1 block text-xs font-normal text-ink-soft">Approved notes that every new brief for this association takes into account.</span></label>
        </fieldset>
        {canEdit && <SubmitButton pending="Saving…" className="mt-4 rounded-full bg-night-900 px-4 py-2 text-sm font-medium text-white">Save details</SubmitButton>}
        {canEdit && (
          <p className="mt-4 text-sm text-ink-soft">
            Reviewer accounts: {reviewerAccounts.length ? reviewerAccounts.join(", ") : "none yet"}. {reviewerAccounts.length ? "They sign off in the app." : "Without one, sign-off still works: when a film is ready, the review page lets you email the reviewer emails above and record their answer, marked as recorded on their behalf."}
          </p>
        )}
      </form>

      <form action={saveBrand} className={box} encType="multipart/form-data">
        <input type="hidden" name="id" value={id} />
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight">Brand</h2>
          <span className="text-xs text-ink-soft">{brandRow ? `Version ${brandRow.version}` : "No brand yet"}</span>
        </div>
        <fieldset disabled={!canEdit} className="mt-3 grid gap-4 sm:grid-cols-2">
          {([["primary", "Primary colour", "Lower thirds and the end card background."], ["accent", "Accent colour", "Highlights and rules."], ["text", "Text colour", "Body text on light backgrounds."], ["background", "Background colour", "Card and caption backgrounds."]] as const).map(([k, l, help]) => (
            <label key={k} className="block text-sm font-medium">{l}
              <span className="mt-1 flex items-center gap-2">
                <span aria-hidden="true" className="h-8 w-8 shrink-0 rounded border border-line" style={{ background: c[k] }} />
                <input name={k} required pattern="#[0-9a-fA-F]{6}" defaultValue={c[k]} className="w-full rounded border border-line bg-card px-3 py-2 font-mono text-ink" />
              </span>
              <span className="mt-1 block text-xs font-normal text-ink-soft">{help}</span>
            </label>
          ))}
          <label className="block text-sm font-medium">Heading font
            <select name="headingFont" defaultValue={brand?.typography.headingFont ?? "Inter"} className={field}>{FONTS.map((f) => <option key={f}>{f}</option>)}</select></label>
          <label className="block text-sm font-medium">Body font
            <select name="bodyFont" defaultValue={brand?.typography.bodyFont ?? "Inter"} className={field}>{FONTS.map((f) => <option key={f}>{f}</option>)}</select></label>
          <div className="sm:col-span-2">
            <p className="text-sm font-medium">Logo</p>
            {logoUrl ? <img src={logoUrl} alt={`${a.name} logo`} className="mt-1 max-h-16 rounded border border-line bg-white p-1" /> : <p className="text-sm text-ink-soft">No logo. Films end with the name in text.</p>}
            <label className="mt-2 block text-sm">Replace with a PNG (under 2 MB, transparent background works best)
              <input name="logo" type="file" accept="image/png" className="mt-1 block text-sm" /></label>
            {logoUrl && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" name="removeLogo" /> Remove the logo</label>}
          </div>
        </fieldset>
        <p className="mt-3 text-xs text-ink-soft">Use only branding the association has supplied or approved. Saving makes a new version; films already made keep theirs.</p>
        {canEdit && <SubmitButton pending="Saving…" className="mt-4 rounded-full bg-night-900 px-4 py-2 text-sm font-medium text-white">Save brand</SubmitButton>}
      </form>
    </main>
  );
}
