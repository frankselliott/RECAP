import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";

export default async function Associations() {
  const { sb } = await requireUser();
  // Row-level security: each person sees only the associations they belong to (RECAP editors see all).
  const { data } = await sb.from("associations").select("id, name, country, illustrative, website, default_currency").order("name");
  return (
    <main className="max-w-3xl">
      <h1 className="text-3xl font-bold tracking-tight">Associations</h1>
      <p className="mt-2 text-ink-soft">Each association's brand, website, call to action and reviewers. Films, social cards and the publication package use these settings.</p>
      <ul className="mt-6 divide-y divide-line border-y border-line">
        {(data ?? []).map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1">
              <Link href={`/settings/associations/${a.id}`} className="font-medium underline-offset-2 hover:underline">{a.name}</Link>
              <p className="text-sm text-ink-soft">{[a.country, a.website, a.default_currency].filter(Boolean).join(" · ")}{a.illustrative ? " · illustrative, not reviewed by the organisation" : ""}</p>
            </div>
            <Link href={`/settings/associations/${a.id}`} className="rounded-full border border-ink px-3 py-1 text-sm">Open</Link>
          </li>
        ))}
        {!data?.length && <li className="p-4 text-ink-soft">You don't belong to any association yet.</li>}
      </ul>
    </main>
  );
}
