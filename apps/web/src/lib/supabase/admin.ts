import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "../env";

/**
 * Service-role client. Bypasses row-level security, so it is used ONLY after
 * the caller has been authorised in code (e.g. a valid contributor token
 * scoped to one story), never with identifiers taken straight from a request.
 */
export function adminClient() {
  return createClient(env.supabaseUrl, env.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
