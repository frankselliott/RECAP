import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "../env";

/** Supabase client acting as the signed-in person: row-level security applies. */
export async function userClient() {
  const store = await cookies();
  return createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          /* called from a Server Component: the proxy refreshes the session instead */
        }
      },
    },
  });
}

export async function requireUser() {
  const sb = await userClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) redirect("/sign-in");
  return { sb, user: data.user };
}
