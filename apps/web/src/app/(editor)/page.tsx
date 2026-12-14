import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { STAGES, stageIndex } from "@/components/story-stage";

const STATUS_LABEL: Record<string, string> = {
  "brief-draft": "Brief to approve",
  "brief-approved": "Brief approved",
  capturing: "Filming",
  "needs-material": "Something needs attention",
  "first-cut-running": "First cut in production",
  "first-cut-ready": "First cut ready",
  "in-review": "In review",
  approved: "Approved",
  failed: "Something needs attention",
  "changes-requested": "Changes requested",
  "awaiting-association": "Waiting for the association",
  "awaiting-featured-org": "Waiting for the featured organisation",
  packaged: "Package ready",
};
const needsAttention = (s: string) => s === "needs-material" || s === "failed";

type Row = { id: string; title: string; priority: string; status: string; due_date: string | null; responsible: string | null; next_action: string | null; created_at: string; request: { desiredOutcome?: string }; associations: { name: string } | null };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export default async function Stories({ searchParams }: { searchParams: Promise<{ q?: string; stage?: string; due?: string; sort?: string }> }) {
  const { sb } = await requireUser();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const stage = sp.stage ?? "";
  const due = sp.due ?? "";
  const sort = sp.sort === "newest" ? "newest" : "due";
  let query = sb.from("stories").select("id, title, priority, status, due_date, responsible, next_action, created_at, request, associations(name)");
  query = sort === "newest" ? query.order("created_at", { ascending: false }) : query.order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
  const { data } = await query;
  const today = new Date();
  const weekEnd = new Date(today.getTime() + 7 * 86400_000);
  const all = (data ?? []) as unknown as Row[];
  const stories = all.filter((s) => {
    if (q && !`${s.title} ${s.associations?.name ?? ""} ${s.responsible ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (stage === "attention" && !needsAttention(s.status)) return false;
    if (/^\d$/.test(stage) && stageIndex(s.status) !== Number(stage)) return false;
    if (due === "week" && !(s.due_date && s.due_date <= isoDay(weekEnd) && stageIndex(s.status) < 5)) return false;
    return true;
  });
  const counts = STAGES.map((_, i) => all.filter((s) => stageIndex(s.status) === i).length);
  const attention = all.filter((s) => needsAttention(s.status)).length;
  const filtered = !!(q || stage || due || sort !== "due");
  const dueLabel = (d: string | null) => (!d ? "No date" : d < isoDay(today) ? `${d} (overdue)` : d);

  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-3xl">Stories</h1>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <a href="/api/export/stories" className="underline">Download CSV</a>
          <form action="/api/export/monthly" method="get" className="flex flex-wrap items-center gap-2">
            <label htmlFor="month" className="text-ink-soft">Monthly report</label>
            <input id="month" type="month" name="month" defaultValue={today.toISOString().slice(0, 7)} className="max-w-[11rem] rounded border border-line px-2 py-1" />
            <button className="underline">Download</button>
          </form>
          <Link href="/stories/new" className="rounded bg-ink px-4 py-2 font-medium text-white">
            New story
          </Link>
        </div>
      </div>

      <nav aria-label="Stories by stage" className="mt-6 flex flex-wrap gap-2 text-sm">
        {[["", `All (${all.length})`], ["attention", `Needs attention (${attention})`], ...STAGES.map((s, i) => [String(i), `${s} (${counts[i]})`])].map(([v, l]) => (
          <Link key={v} href={{ pathname: "/", query: { ...(q && { q }), ...(due && { due }), ...(sort !== "due" && { sort }), ...(v && { stage: v }) } }} aria-current={stage === v ? "page" : undefined} className={`rounded-full border px-3 py-1 ${stage === v ? "border-ink bg-ink text-white" : "border-line bg-card"} ${v === "attention" && attention ? "text-alert" : ""} ${v === "attention" && attention && stage === v ? "text-white" : ""}`}>
            {l}
          </Link>
        ))}
      </nav>

      <form method="get" className="mt-3 flex flex-wrap items-end gap-3 text-sm" role="search">
        {stage && <input type="hidden" name="stage" value={stage} />}
        <label className="text-ink-soft">Search
          <input name="q" type="search" defaultValue={q} placeholder="Title, association or person" className="mt-0.5 block w-64 max-w-full rounded border border-line bg-card px-2 py-1 text-ink" />
        </label>
        <label className="text-ink-soft">Due
          <select name="due" defaultValue={due} className="mt-0.5 block rounded border border-line bg-card px-2 py-1 text-ink">
            <option value="">Any time</option>
            <option value="week">This week or overdue</option>
          </select>
        </label>
        <label className="text-ink-soft">Order
          <select name="sort" defaultValue={sort} className="mt-0.5 block rounded border border-line bg-card px-2 py-1 text-ink">
            <option value="due">Due date</option>
            <option value="newest">Newest first</option>
          </select>
        </label>
        <button className="rounded border border-ink px-3 py-1">Apply</button>
        {filtered && <Link href="/" className="py-1 underline">Clear</Link>}
      </form>

      {/* Phones: one card per story, with the status and next action visible. */}
      <ul className="mt-4 space-y-3 sm:hidden" data-testid="story-cards">
        {stories.map((s) => (
          <li key={s.id} className="rounded-lg border border-line bg-card p-3 text-sm [overflow-wrap:anywhere]">
            <Link href={`/stories/${s.id}`} className="font-medium underline-offset-2 hover:underline">{s.title}</Link>
            <p className="text-ink-soft">{s.associations?.name} · {s.priority === "lead" ? "Lead" : "Supporting"} · due {dueLabel(s.due_date)}</p>
            <p className={`mt-1 font-medium ${needsAttention(s.status) ? "text-alert" : ""}`}>{STATUS_LABEL[s.status] ?? s.status}</p>
            <p className="text-ink-soft">{s.next_action}</p>
          </li>
        ))}
      </ul>

      <div className="mt-4 hidden sm:block">
        <table className="w-full border-collapse text-sm">
          <thead className="text-left text-ink-soft">
            <tr className="border-b border-line">
              <th className="py-2 font-normal">Story</th>
              <th className="font-normal">Status</th>
              <th className="font-normal">Next action</th>
              <th className="font-normal">Due</th>
              <th className="hidden font-normal lg:table-cell">Association</th>
              <th className="hidden font-normal xl:table-cell">Objective</th>
              <th className="hidden font-normal lg:table-cell">Responsible</th>
            </tr>
          </thead>
          <tbody>
            {stories.map((s) => (
              <tr key={s.id} className="border-b border-line align-top">
                <td className="py-3 pr-3">
                  <span className="mr-2 rounded bg-line px-1.5 py-0.5 text-xs">{s.priority === "lead" ? "Lead" : "Supporting"}</span>
                  <Link href={`/stories/${s.id}`} className="font-medium underline-offset-2 hover:underline">{s.title}</Link>
                  <span className="block text-xs text-ink-soft lg:hidden">{s.associations?.name}</span>
                </td>
                <td className={`pr-3 ${needsAttention(s.status) ? "text-alert" : ""}`}>{STATUS_LABEL[s.status] ?? s.status}</td>
                <td className="pr-3 text-ink-soft [overflow-wrap:anywhere]">{s.next_action}</td>
                <td className="pr-3 whitespace-nowrap">{dueLabel(s.due_date)}</td>
                <td className="hidden pr-3 lg:table-cell">{s.associations?.name}</td>
                <td className="hidden max-w-56 pr-3 text-ink-soft xl:table-cell">{s.request?.desiredOutcome}</td>
                <td className="hidden lg:table-cell">{s.responsible}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!stories.length && <p className="mt-10 text-ink-soft">{all.length ? "No stories match." : "No stories yet."}</p>}
    </main>
  );
}
