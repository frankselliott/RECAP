/**
 * Set up the shared account for the open demo (OPEN_DEMO=1). The account must already exist:
 * create it yourself in Supabase (Authentication > Users > Add user). This script creates no users.
 *
 * It makes the account a RECAP editor LIMITED to the demo organisations (editor_scopes), so the
 * public can't see or change anything else, can't edit organisation settings and can't delete.
 * The illustrative organisations from the new-story flow are added if they don't exist yet.
 *
 *   npm run open-demo-account:hosted -- <auth-user-id> [extra-association-slug ...]
 */
import { createClient } from "@supabase/supabase-js";
import { ORGANISATIONS } from "../../packages/studio/src/knowledge.js";

const [userId, ...extra] = process.argv.slice(2);
if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Usage: open-demo-account <auth-user-id> [extra-association-slug ...]");
const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set (e.g. in .env.hosted.local).");
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const host = new URL(url).host;

const { data: u, error: ue } = await sb.auth.admin.getUserById(userId);
if (ue || !u.user) throw new Error(`No auth user with id ${userId} on ${host}: ${ue?.message ?? "not found"}`);

// The organisations the open demo works with: the new-story flow's, plus any named.
const ids: string[] = [];
for (const o of ORGANISATIONS) {
  let { data } = await sb.from("associations").select("id").eq("slug", o.key).maybeSingle();
  if (!data) {
    const made = await sb.from("associations").insert({ slug: o.key, name: o.name, country: o.country, website: o.website?.replace(/^https?:\/\//, "") ?? null, illustrative: true }).select("id").single();
    if (made.error) throw new Error(made.error.message);
    data = made.data;
    console.log(`Added illustrative organisation ${o.name}.`);
  }
  ids.push(data.id);
}
for (const slug of extra) {
  const { data } = await sb.from("associations").select("id, illustrative").eq("slug", slug).maybeSingle();
  if (!data) throw new Error(`No association with slug ${slug}`);
  if (!data.illustrative) console.warn(`Warning: ${slug} is not marked illustrative; the public will see it.`);
  ids.push(data.id);
}

// Scope first, then the editor role, so the account is never an unscoped editor, even briefly.
const { error: se } = await sb.from("editor_scopes").upsert(ids.map((association_id) => ({ user_id: userId, association_id })), { onConflict: "user_id,association_id", ignoreDuplicates: true });
if (se) throw new Error(se.message);
const { data: rows, error: re } = await sb.from("memberships").select("roles").eq("user_id", userId).is("association_id", null);
if (re) throw new Error(re.message);
if (!rows.some((r) => (r.roles as string[]).includes("recap_editor"))) {
  const { error } = rows.length
    ? await sb.from("memberships").update({ roles: [...new Set([...(rows[0]!.roles as string[]), "recap_editor"])] }).eq("user_id", userId).is("association_id", null)
    : await sb.from("memberships").insert({ user_id: userId, association_id: null, roles: ["recap_editor"] });
  if (error) throw new Error(error.message);
}
console.log(`${u.user.email} is the open-demo editor on ${host}, limited to ${ids.length} organisation(s).`);
