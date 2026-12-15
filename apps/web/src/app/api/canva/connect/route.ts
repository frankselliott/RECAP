import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { authorizeUrl, pkcePair } from "@studio/engine";
import { hashState, missingCanvaConfig, seal } from "@studio/core";
import { canvaRedirectUri, canvaServerEnv } from "@/lib/canva";
import { actorFor } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { userClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";

/** Start Canva OAuth (PKCE). RECAP editors only. */
export async function GET() {
  if (env.openDemo) return NextResponse.json({ error: "Canva can\'t be connected from the open demo." }, { status: 403 });
  const { data } = await (await userClient()).auth.getUser();
  if (!data.user) return NextResponse.redirect(`${env.appUrl}/sign-in`);
  if (!(await actorFor(data.user)).recapEditor) return NextResponse.json({ error: "Only a RECAP editor can connect Canva." }, { status: 403 });
  const ce = canvaServerEnv();
  const missing = missingCanvaConfig(ce);
  if (missing.length) return NextResponse.redirect(`${env.appUrl}/settings/canva?error=${encodeURIComponent(`Missing server settings: ${missing.join(", ")}`)}`);
  const { verifier, challenge } = pkcePair();
  const state = randomBytes(32).toString("base64url");
  await adminClient().from("canva_oauth_states").insert({ state_hash: hashState(state), sealed_verifier: seal(verifier, ce.tokenKey!), created_by: data.user.id, expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
  return NextResponse.redirect(authorizeUrl({ clientId: ce.clientId!, redirectUri: canvaRedirectUri(), challenge, state }));
}
