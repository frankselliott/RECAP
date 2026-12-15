import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";

/** Keeps the editor's Supabase session fresh. Contributor links (/c/...) need no session. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const sb = createServerClient(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await sb.auth.getUser();
  // Open demo: a visitor without a session is signed in as the shared demo account, server side.
  // The password never reaches the browser; only the usual session cookies do.
  const creds = env.openDemo ? env.openDemoCredentials : null;
  if (!data.user && creds) {
    const { error } = await sb.auth.signInWithPassword(creds);
    if (error) console.error(`[open-demo] sign-in failed: ${error.status ?? ""} ${error.code ?? ""}`.trim());
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|c/|r/|demo|sample|how-it-works|guide|api/contributor|api/health).+)"] };
