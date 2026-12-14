import { NextResponse } from "next/server";
import { storiesCsv } from "@studio/core";
import { userClient } from "@/lib/supabase/server";

/** Stories screen as CSV, limited by the signed-in person's own access (row-level security). */
export async function GET() {
  const sb = await userClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return new NextResponse(await storiesCsv(sb), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="stories-${new Date().toISOString().slice(0, 10)}.csv"`, "cache-control": "no-store" } });
}
