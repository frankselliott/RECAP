/**
 * CSV exports for existing production trackers and monthly pilot reporting.
 * Plain data only: no outcome is inferred, and reported outcomes are listed
 * as reported.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** RFC 4180 quoting, plus a leading apostrophe on cells a spreadsheet would treat as a formula. */
export function csvCell(v: unknown): string {
  if (v == null) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (header: string[], rows: unknown[][]) => [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

const STORY_COLS = "id, title, priority, status, due_date, responsible, next_action, request, published_on, currency, budget_agreed, contractor_committed, spend_actual, processing_spend, contributor_hours, editorial_hours, illustrative, created_at, associations(name)";
type StoryRow = Record<string, unknown> & { associations: { name: string } | null; request: { desiredOutcome?: string } };

/** The Stories screen as CSV, read with the signed-in person's own client (row-level security applies). */
export async function storiesCsv(sb: SupabaseClient): Promise<string> {
  const { data, error } = await sb.from("stories").select(STORY_COLS).order("due_date", { ascending: true, nullsFirst: false });
  if (error) throw new Error(error.message);
  return toCsv(
    ["Story", "Lead or supporting", "Association", "Objective", "Due", "Responsible", "Status", "Next action", "Illustrative"],
    ((data ?? []) as unknown as StoryRow[]).map((s) => [s.title, s.priority, s.associations?.name, s.request?.desiredOutcome, s.due_date, s.responsible, s.status, s.next_action, s.illustrative ? "yes" : "no"]),
  );
}

/**
 * Monthly pilot report: stories created, published or with outcomes reported in the month,
 * with budget, spend, time and reported outcomes. `month` is YYYY-MM.
 */
export async function monthlyCsv(sb: SupabaseClient, month: string): Promise<string> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Month must be YYYY-MM.");
  const start = `${month}-01`;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const { data: outcomes } = await sb.from("story_outcomes").select("story_id, kind, count, note, reported_by, reported_on").gte("reported_on", start).lt("reported_on", end);
  const { data: stories, error } = await sb.from("stories").select(STORY_COLS);
  if (error) throw new Error(error.message);
  const inMonth = (d: unknown) => typeof d === "string" && d >= start && d < end;
  const rows = ((stories ?? []) as unknown as StoryRow[]).filter(
    (s) => inMonth(String(s.created_at).slice(0, 10)) || inMonth(s.published_on) || (outcomes ?? []).some((o) => o.story_id === s.id),
  );
  return toCsv(
    ["Month", "Story", "Association", "Illustrative", "Status", "Published", "Currency", "Agreed budget", "Contractor commitments", "Actual spend", "Processing spend", "Contributor hours", "Editorial hours", "Membership enquiries", "Policy engagement", "Business conversations", "Media pick-up", "Other outcomes", "Outcome notes (as reported)"],
    rows.map((s) => {
      const os = (outcomes ?? []).filter((o) => o.story_id === s.id);
      const n = (k: string) => os.filter((o) => o.kind === k).reduce((a, o) => a + o.count, 0) || "";
      return [month, s.title, s.associations?.name, s.illustrative ? "yes" : "no", s.status, s.published_on, s.currency, s.budget_agreed, s.contractor_committed, s.spend_actual, s.processing_spend, s.contributor_hours, s.editorial_hours, n("membership-enquiry"), n("policy-engagement"), n("business-conversation"), n("media-pickup"), n("other"), os.map((o) => `${o.reported_on} ${o.reported_by}: ${o.note}`).join(" | ")];
    }),
  );
}
