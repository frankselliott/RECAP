import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";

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

export default async function Stories() {
  const { sb } = await requireUser();
  const { data: stories } = await sb
    .from("stories")
    .select("id, title, priority, status, due_date, responsible, next_action, request, associations(name)")
    .order("due_date", { ascending: true, nullsFirst: false });
  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-3xl">Stories</h1>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <a href="/api/export/stories" className="underline">Download CSV</a>
          <form action="/api/export/monthly" method="get" className="flex items-center gap-2">
            <label htmlFor="month" className="text-ink-soft">Monthly report</label>
            <input id="month" type="month" name="month" defaultValue={new Date().toISOString().slice(0, 7)} className="rounded border border-line px-2 py-1" />
            <button className="underline">Download</button>
          </form>
          <Link href="/stories/new" className="rounded bg-ink px-4 py-2 font-medium text-white">
            New story
          </Link>
        </div>
      </div>
      <div className="mt-6 overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead className="text-left text-ink-soft">
            <tr className="border-b border-line">
              <th className="py-2 font-normal">Story</th>
              <th className="font-normal">Association</th>
              <th className="font-normal">Objective</th>
              <th className="font-normal">Due</th>
              <th className="font-normal">Responsible</th>
              <th className="font-normal">Status</th>
              <th className="font-normal">Next action</th>
            </tr>
          </thead>
          <tbody>
            {(stories ?? []).map((s) => (
              <tr key={s.id} className="border-b border-line align-top">
                <td className="py-3 pr-3">
                  <span className="mr-2 rounded bg-line px-1.5 py-0.5 text-xs">{s.priority === "lead" ? "Lead" : "Supporting"}</span>
                  <Link href={`/stories/${s.id}`} className="font-medium underline-offset-2 hover:underline">
                    {s.title}
                  </Link>
                </td>
                <td className="pr-3">{(s.associations as unknown as { name: string } | null)?.name}</td>
                <td className="max-w-56 pr-3 text-ink-soft">{(s.request as { desiredOutcome?: string }).desiredOutcome}</td>
                <td className="pr-3 whitespace-nowrap">{s.due_date}</td>
                <td className="pr-3">{s.responsible}</td>
                <td className={`pr-3 ${s.status === "needs-material" || s.status === "failed" ? "text-alert" : ""}`}>{STATUS_LABEL[s.status] ?? s.status}</td>
                <td className="text-ink-soft">{s.next_action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!stories?.length && <p className="mt-10 text-ink-soft">No stories yet.</p>}
    </main>
  );
}
