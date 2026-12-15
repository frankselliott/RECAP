import { NextResponse, type NextRequest } from "next/server";
import { canvaAuth, hashState, unseal } from "@studio/core";
import { canvaRedirectUri, canvaServerEnv } from "@/lib/canva";
import { actorFor } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { userClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";

const back = (q: string) => NextResponse.redirect(`${env.appUrl}/settings/canva?${q}`);

/** Canva OAuth callback: checks state, exchanges the code server-side, stores sealed tokens. */
export async function GET(req: NextRequest) {
  if (env.openDemo) return NextResponse.json({ error: "Canva can\'t be connected from the open demo." }, { status: 403 });
  const { data } = await (await userClient()).auth.getUser();
  if (!data.user || !(await actorFor(data.user)).recapEditor) return NextResponse.json({ error: "Only a RECAP editor can connect Canva." }, { status: 403 });
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return back(`error=${encodeURIComponent(`Canva did not connect: ${p.get("error_description") ?? p.get("error")}`)}`);
  const code = p.get("code");
  const state = p.get("state");
  if (!code || !state) return back("error=Missing%20code%20or%20state");
  const sb = adminClient();
  const { data: row } = await sb.from("canva_oauth_states").delete().eq("state_hash", hashState(state)).eq("created_by", data.user.id).select("sealed_verifier, expires_at").maybeSingle();
  if (!row || new Date(row.expires_at) < new Date()) return back("error=This%20Canva%20sign-in%20expired.%20Try%20again.");
  const ce = canvaServerEnv();
  try {
    await canvaAuth(sb, ce, data.user.id).exchangeCode(code, unseal(row.sealed_verifier, ce.tokenKey!), canvaRedirectUri());
  } catch (e) {
    return back(`error=${encodeURIComponent(e instanceof Error ? e.message : "Canva sign-in failed")}`);
  }
  return back("connected=1");
}
