/**
 * Give an EXISTING Supabase Auth user the RECAP editor role (all associations), the way
 * actorFor() in apps/web/src/lib/review.ts reads it: a memberships row with
 * association_id = null and roles containing "recap_editor". Creates no users.
 *
 *   npm run grant-editor:hosted -- <auth-user-id>
 */
import { createClient } from "@supabase/supabase-js";

const userId = process.argv[2];
if (!userId || !/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Usage: grant-editor <auth-user-id>");
const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set (e.g. in .env.hosted.local).");
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { data: u, error: ue } = await sb.auth.admin.getUserById(userId);
if (ue || !u.user) throw new Error(`No auth user with id ${userId} in ${new URL(url).host}: ${ue?.message ?? "not found"}`);
// A null association_id is not covered by the unique constraint, so check before inserting.
const { data: rows, error: re } = await sb.from("memberships").select("roles").eq("user_id", userId).is("association_id", null);
if (re) throw new Error(re.message);
if (rows.some((r) => (r.roles as string[]).includes("recap_editor"))) {
  console.log(`${u.user.email} is already a RECAP editor on ${new URL(url).host}.`);
} else if (rows.length) {
  const { error } = await sb.from("memberships").update({ roles: [...new Set([...(rows[0]!.roles as string[]), "recap_editor"])] }).eq("user_id", userId).is("association_id", null);
  if (error) throw new Error(error.message);
  console.log(`Added recap_editor for ${u.user.email} on ${new URL(url).host}.`);
} else {
  const { error } = await sb.from("memberships").insert({ user_id: userId, association_id: null, roles: ["recap_editor"] });
  if (error) throw new Error(error.message);
  console.log(`${u.user.email} is now a RECAP editor on ${new URL(url).host}.`);
}
