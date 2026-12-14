import Link from "next/link";
import { findOrganisation } from "@studio/core";
import { DONE, STAGES, stageIndex } from "@/components/story-stage";
import { requireUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Row = { id: string; title: string; status: string; due_date: string | null; next_action: string | null; created_at: string; capture_method: string; associations: { name: string; slug: string; country: string | null } | null };

const THEIRS = new Set(["capturing", "awaiting-association", "awaiting-featured-org"]);
const waitingOn = (s: string, org: string) => (stageIndex(s) >= DONE ? "Done" : s === "needs-material" || s === "failed" ? "Needs you" : THEIRS.has(s) ? org : "RECAP team");
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-AU", { day: "numeric", month: "short" }) : "–");

function MiniStages({ status }: { status: string }) {
  const at = stageIndex(status);
  return (
    <span className="flex gap-0.5" aria-label={at >= DONE ? "All stages done" : `Stage: ${STAGES[at]}`}>
      {STAGES.map((s, i) => (
        <span key={s} title={s} className={`h-1.5 w-5 ${i < at ? "bg-night-300" : i === at ? "bg-green-500" : "bg-line"}`} />
      ))}
    </span>
  );
}

/**
 * RECAP's view across every organisation: what's on the go, where, at which stage,
 * and who each story is waiting on. Filters stay in the address so a view can be shared.
 */
export default async function Overview({ searchParams }: { searchParams: Promise<{ org?: string; country?: string; stage?: string }> }) {
  const { sb } = await requireUser();
  const sp = await searchParams;
  const { data } = await sb.from("stories").select("id, title, status, due_date, next_action, created_at, capture_method, associations(name, slug, country)").order("due_date", { ascending: true, nullsFirst: false }).limit(500);
  const all = (data ?? []) as unknown as Row[];
  const orgs = [...new Map(all.map((s) => [s.associations?.slug ?? "", s.associations])).values()].filter(Boolean) as NonNullable<Row["associations"]>[];
  const countries = [...new Set(all.map((s) => s.associations?.country).filter(Boolean) as string[])].sort();
  const rows = all.filter((s) => (!sp.org || s.associations?.slug === sp.org) && (!sp.country || s.associations?.country === sp.country) && (!sp.stage || String(stageIndex(s.status)) === sp.stage));
  const live = rows.filter((s) => stageIndex(s.status) < DONE);
  const today = new Date().toISOString().slice(0, 10);
  const overdue = live.filter((s) => s.due_date && s.due_date < today).length;
  const needsYou = live.filter((s) => waitingOn(s.status, "") === "Needs you" || waitingOn(s.status, "") === "RECAP team").length;
  const byOrg = new Map<string, Row[]>();
  for (const s of rows) byOrg.set(s.associations?.slug ?? "?", [...(byOrg.get(s.associations?.slug ?? "?") ?? []), s]);
  const link = (patch: Record<string, string | undefined>) => {
    const q = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/overview${q.size ? `?${q}` : ""}`;
  };

  return (
    <main>
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">RECAP overview</p>
      <h1 className="mt-1 text-4xl font-bold tracking-tight">Every story on the go</h1>

      <dl className="mt-6 grid grid-cols-2 border-y border-line bg-card sm:grid-cols-4" data-testid="overview-counts">
        {[
          ["On the go", live.length],
          ["Organisations", new Set(rows.map((s) => s.associations?.slug)).size],
          ["Waiting on RECAP", needsYou],
          ["Past due", overdue],
        ].map(([k, v]) => (
          <div key={String(k)} className="border-line px-4 py-3 [&:not(:first-child)]:border-l">
            <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">{k}</dt>
            <dd className={`font-mono text-3xl tabular ${k === "Past due" && Number(v) > 0 ? "text-ochre-ink" : ""}`}>{v}</dd>
          </div>
        ))}
      </dl>

      <nav className="mt-6 flex flex-wrap gap-x-6 gap-y-3 text-sm" aria-label="Filter the overview">
        <span className="flex flex-wrap items-center gap-1.5"><span className="text-ink-soft">Organisation</span>
          <Link href={link({ org: undefined })} className={`rounded-full px-2.5 py-0.5 ${!sp.org ? "bg-night-900 text-white" : "bg-card"}`}>All</Link>
          {orgs.map((o) => <Link key={o.slug} href={link({ org: o.slug })} className={`rounded-full px-2.5 py-0.5 ${sp.org === o.slug ? "bg-night-900 text-white" : "bg-card"}`}>{o.name}</Link>)}
        </span>
        {countries.length > 1 && (
          <span className="flex flex-wrap items-center gap-1.5"><span className="text-ink-soft">Country</span>
            <Link href={link({ country: undefined })} className={`rounded-full px-2.5 py-0.5 ${!sp.country ? "bg-night-900 text-white" : "bg-card"}`}>All</Link>
            {countries.map((c) => <Link key={c} href={link({ country: c })} className={`rounded-full px-2.5 py-0.5 ${sp.country === c ? "bg-night-900 text-white" : "bg-card"}`}>{c}</Link>)}
          </span>
        )}
        <span className="flex flex-wrap items-center gap-1.5"><span className="text-ink-soft">Stage</span>
          <Link href={link({ stage: undefined })} className={`rounded-full px-2.5 py-0.5 ${!sp.stage ? "bg-night-900 text-white" : "bg-card"}`}>All</Link>
          {[...STAGES, "Done"].map((s, i) => <Link key={s} href={link({ stage: String(i) })} className={`rounded-full px-2.5 py-0.5 ${sp.stage === String(i) ? "bg-night-900 text-white" : "bg-card"}`}>{s}</Link>)}
        </span>
      </nav>

      {rows.length === 0 && (
        <p className="mt-8 border-y border-line bg-card px-4 py-6">No stories match. <Link href="/stories/new" className="font-semibold text-green-700 underline">Start a story</Link>: pick an organisation, its products and how it&apos;s filmed.</p>
      )}

      <div className="mt-8 space-y-10" data-testid="overview-groups">
        {[...byOrg.entries()].map(([slug, list]) => {
          const a = list[0]!.associations;
          const profile = findOrganisation(slug);
          return (
            <section key={slug} aria-labelledby={`org-${slug}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-night-900 pb-2">
                <h2 id={`org-${slug}`} className="text-2xl font-semibold">{a?.name ?? "Unknown"} <span className="text-base font-normal text-ink-soft">{a?.country ?? ""}</span></h2>
                <span className="font-mono text-sm text-ink-soft tabular">{list.filter((s) => stageIndex(s.status) < DONE).length} on the go · {list.length} total</span>
              </div>
              {profile && <p className="mt-2 max-w-[48rem] text-sm text-ink-soft">{profile.recapLink.text}</p>}
              <ol className="mt-2 divide-y divide-line border-b border-line bg-card">
                {list.map((s, i) => {
                  const who = waitingOn(s.status, a?.name ?? "the organisation");
                  return (
                    <li key={s.id} className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-2 px-3 py-3 sm:grid-cols-[40px_minmax(0,1fr)_160px_110px_70px]">
                      <span className="font-mono text-sm text-ink-soft tabular">{String(i + 1).padStart(2, "0")}</span>
                      <span className="min-w-0">
                        <Link href={`/stories/${s.id}`} className="font-semibold hover:underline">{s.title}</Link>
                        <span className="block truncate text-sm text-ink-soft">{s.next_action ?? ""}</span>
                      </span>
                      <span className="col-start-2 flex flex-col gap-1 pt-1 sm:col-start-auto"><MiniStages status={s.status} /><span className="text-xs text-ink-soft">{stageIndex(s.status) >= DONE ? "Package ready" : STAGES[stageIndex(s.status)]}</span></span>
                      <span className="col-start-2 text-sm sm:col-start-auto">
                        <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${who === "Done" ? "bg-green-500" : who === "Needs you" ? "bg-ochre" : who === "RECAP team" ? "bg-night-700" : "bg-night-300"}`} />
                        {who}
                      </span>
                      <span className={`col-start-2 font-mono text-sm tabular sm:col-start-auto sm:text-right ${s.due_date && s.due_date < today && stageIndex(s.status) < DONE ? "text-ochre-ink" : "text-ink-soft"}`}>{day(s.due_date)}</span>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </main>
  );
}
