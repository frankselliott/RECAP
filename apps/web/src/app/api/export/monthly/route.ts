import { NextResponse, type NextRequest } from "next/server";
import { monthlyCsv } from "@studio/core";
import { userClient } from "@/lib/supabase/server";

/** Monthly pilot report (budget, time, reported outcomes) for ?month=YYYY-MM. */
export async function GET(req: NextRequest) {
  const sb = await userClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const month = req.nextUrl.searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
  try {
    return new NextResponse(await monthlyCsv(sb, month), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="pilot-report-${month}.csv"`, "cache-control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Export failed" }, { status: 400 });
  }
}
