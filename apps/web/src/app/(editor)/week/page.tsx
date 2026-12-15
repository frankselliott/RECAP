import Link from "next/link";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/supabase/server";
import { DONE, STAGES, stageIndex } from "@/components/story-stage";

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
const THEIRS = new Set(["capturing", "awaiting-association", "awaiting-featured-org"]);
const COLUMNS = [
  { key: "us", title: "Waiting on us", help: "Briefs to approve, cuts to review, packages to make.", empty: "Nothing waiting on the team.", has: (s: { status: string }) => stageIndex(s.status) < DONE && !THEIRS.has(s.status) },
  { key: "them", title: "Waiting on the association", help: "Filming, or the association's sign-off.", empty: "Nothing out with associations.", has: (s: { status: string }) => THEIRS.has(s.status) },
  { key: "done", title: "Done this week", help: "Packages ready to post.", empty: "Nothing finished yet this week.", has: (s: { status: string }) => stageIndex(s.status) >= DONE },
];

async function markAllRead() {
  "use server";
  const { sb } = await requireUser();
  await sb.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  revalidatePath("/week");
}

type Row = { id: string; title: string; priority: string; status: string; due_date: string | null; responsible: string | null; next_action: string | null; created_at: string; updated_at: string; request: { desiredOutcome?: string }; associations: { name: string } | null };

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export default async function Stories({ searchParams }: { searchParams: Promise<{ q?: string; stage?: string; due?: string; sort?: string; view?: string }> }) {
  const { sb } = await requireUser();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 100);
  const stage = sp.stage ?? "";
  const due = sp.due ?? "";
  const sort = sp.sort === "newest" ? "newest" : "due";
  const showAll = sp.view === "all" || !!(sp.q || sp.stage || sp.due || sp.sort);
  let query = sb.from("stories").select("id, title, priority, status, due_date, responsible, next_action, created_at, updated_at, request, associations(name)");
  query = sort === "newest" ? query.order("created_at", { ascending: false }) : query.order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
  const { data } = await query;
  const today = new Date();
  const weekEnd = new Date(today.getTime() + 7 * 86400_000);
  const all = (data ?? []) as unknown as Row[];
  const stories = all.filter((s) => {
    if (q && !`${s.title} ${s.associations?.name ?? ""} ${s.responsible ?? ""}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (stage === "attention" && !needsAttention(s.status)) return false;
    if (/^\d$/.test(stage) && stageIndex(s.status) !== Number(stage)) return false;
    if (due === "week" && !(s.due_date && s.due_date <= isoDay(weekEnd) && stageIndex(s.status) < DONE)) return false;
    return true;
  });
  const counts = [...STAGES, "Done"].map((_, i) => all.filter((s) => stageIndex(s.status) === i).length);
  const attention = all.filter((s) => needsAttention(s.status)).length;
  const filtered = !!(q || stage || due || sort !== "due");
  // This week: everything open that is due within a week (or has no date, or is overdue), plus what finished this week.
  const weekStart = new Date(today.getTime() - 7 * 86400_000);
  const week = all.filter((s) => (stageIndex(s.status) >= DONE ? Date.parse(s.updated_at) >= weekStart.getTime() : !s.due_date || s.due_date <= isoDay(weekEnd)))
    .sort((a, b) => (a.priority === "lead" ? 0 : 1) - (b.priority === "lead" ? 0 : 1));
  const later = all.filter((s) => stageIndex(s.status) < DONE && s.due_date && s.due_date > isoDay(weekEnd)).length;
  const { data: unread } = await sb.from("notifications").select("id, story_id, kind, title, created_at").is("read_at", null).gte("created_at", weekStart.toISOString()).order("created_at", { ascending: false }).limit(8);
  const updates = unread ?? [];
  const days = (from: string, to?: string) => Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 86400_000));
  const ago = (t: string) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const dueLabel = (d: string | null) => (!d ? "No date" : d < isoDay(today) ? `${d} (overdue)` : d);

  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight">Stories</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <details className="relative">
            <summary className="cursor-pointer rounded border border-line bg-card px-3 py-2">Export</summary>
            <div className="absolute right-0 z-10 mt-1 w-64 space-y-3 rounded border border-line bg-card p-3 shadow">
              <a href="/api/export/stories" className="block underline">All stories (CSV)</a>
              <form action="/api/export/monthly" method="get" className="space-y-1">
                <label htmlFor="month" className="block text-ink-soft">Monthly report</label>
                <div className="flex gap-2">
                  <input id="month" type="month" name="month" defaultValue={today.toISOString().slice(0, 7)} className="min-w-0 flex-1 rounded border border-line px-2 py-1" />
                  <button className="underline">Download</button>
                </div>
              </form>
            </div>
          </details>
          <Link href="/stories/new" className="rounded-full bg-night-900 px-4 py-2 font-medium text-white">
            New story
          </Link>
        </div>
      </div>

      <nav aria-label="View" className="mt-4 flex gap-4 border-b border-line text-sm">
        <Link href="/week" aria-current={!showAll ? "page" : undefined} className={`-mb-px border-b-2 pb-2 ${!showAll ? "border-ink font-medium" : "border-transparent text-ink-soft"}`}>This week</Link>
        <Link href="/week?view=all" aria-current={showAll ? "page" : undefined} className={`-mb-px border-b-2 pb-2 ${showAll ? "border-ink font-medium" : "border-transparent text-ink-soft"}`}>All stories</Link>
      </nav>

      {!showAll && (
        <>
          {!!updates.length && (
            <section aria-labelledby="updates" className="mt-6 border-t border-line py-4" data-testid="updates">
              <div className="flex items-center justify-between gap-2">
                <h2 id="updates" className="font-medium">Updates</h2>
                <form action={markAllRead}><button className="text-xs underline">Mark all as read</button></form>
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {updates.map((u) => (
                  <li key={u.id}><Link href={`/stories/${u.story_id}${u.kind === "first-cut-ready" ? "/review" : ""}`} className={`underline-offset-2 hover:underline ${u.kind === "needs-attention" ? "text-alert" : ""}`}>{u.title}</Link> <span className="text-xs text-ink-soft">{ago(u.created_at)}</span></li>
                ))}
              </ul>
            </section>
          )}
          <div className="mt-6 grid gap-6 lg:grid-cols-3" data-testid="this-week">
            {COLUMNS.map((col) => {
              const items = week.filter((s) => col.has(s));
              return (
                <section key={col.title} aria-labelledby={`col-${col.key}`}>
                  <h2 id={`col-${col.key}`} className="text-xl font-bold tracking-tight">{col.title} <span className="text-base text-ink-soft">({items.length})</span></h2>
                  <p className="text-xs text-ink-soft">{col.help}</p>
                  <ul className="mt-3 space-y-3">
                    {items.map((s) => (
                      <li key={s.id} className={`rounded-lg border bg-card p-3 text-sm [overflow-wrap:anywhere] ${s.priority === "lead" ? "border-ink" : "border-line"}`}>
                        {s.priority === "lead" && <p className="text-xs font-medium uppercase tracking-wide">Lead story</p>}
                        <Link href={`/stories/${s.id}`} className="font-medium underline-offset-2 hover:underline">{s.title}</Link>
                        <p className="text-ink-soft">{s.associations?.name} · due {dueLabel(s.due_date)}</p>
                        <p className={`mt-1 ${needsAttention(s.status) ? "text-alert" : ""}`}>{s.next_action}</p>
                        <p className="mt-1 text-xs text-ink-soft">{col.key === "done" ? `Done in ${days(s.created_at, s.updated_at)} days` : `Day ${days(s.created_at)} since the request`}</p>
                      </li>
                    ))}
                    {!items.length && <li className="text-sm text-ink-soft">{col.empty}</li>}
                  </ul>
                </section>
              );
            })}
          </div>
          {later > 0 && <p className="mt-6 text-sm text-ink-soft">{later} more due later. <Link href="/week?view=all" className="underline">See all stories</Link></p>}
        </>
      )}

      {showAll && (<>
      <nav aria-label="Stories by stage" className="mt-6 flex flex-wrap gap-2 text-sm">
        {[["", `All (${all.length})`], ["attention", `Needs attention (${attention})`], ...[...STAGES, "Done"].map((s, i) => [String(i), `${s} (${counts[i]})`])].map(([v, l]) => (
          <Link key={v} href={{ pathname: "/", query: { view: "all", ...(q && { q }), ...(due && { due }), ...(sort !== "due" && { sort }), ...(v && { stage: v }) } }} aria-current={stage === v ? "page" : undefined} className={`rounded-full border px-3 py-1 ${stage === v ? "border-ink bg-ink text-white" : "border-line bg-card"} ${v === "attention" && attention ? "text-alert" : ""} ${v === "attention" && attention && stage === v ? "text-white" : ""}`}>
            {l}
          </Link>
        ))}
      </nav>

      <form method="get" className="mt-3 flex flex-wrap items-end gap-3 text-sm" role="search">
        <input type="hidden" name="view" value="all" />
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
        <button className="rounded-full border border-ink px-3 py-1">Apply</button>
        {filtered && <Link href="/week?view=all" className="py-1 underline">Clear</Link>}
      </form>

      {/* Phones: one card per story, with the status and next action visible. */}
      <ul className="mt-4 space-y-3 sm:hidden" data-testid="story-cards">
        {stories.map((s) => (
          <li key={s.id} className="border-t border-line py-3 text-sm [overflow-wrap:anywhere]">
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
      </>)}
    </main>
  );
}
