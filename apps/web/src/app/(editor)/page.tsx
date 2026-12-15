import Link from "next/link";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

const PATHS = [
  {
    id: "recap",
    label: "RECAP team",
    lead: "Tell a story about any member or partner.",
    steps: ["Pick the organisation and what to make", "Approve the brief and send one filming link", "Review the first cut, then the organisation signs off"],
  },
  {
    id: "member",
    label: "A member organisation",
    lead: "Tell your own story.",
    steps: ["Answer a few questions about your news", "RECAP's editor checks the brief before anyone films", "Film on a phone, guided shot by shot, and approve the film"],
  },
] as const;

/** The front door: choose a side first, then the new-story flow starts with that choice made. */
export default function Start() {
  return (
    <main id="main" className="mx-auto max-w-4xl">
      <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Story Studio</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight md:text-4xl">Who are you making this story as?</h1>
      <p className="mt-3 max-w-2xl text-ink-soft">From a story idea to a brief, a filming link and a branded first cut. Pick a side to start; you can switch to see the other one.</p>
      <div className="mt-8 grid border-y border-line sm:grid-cols-2 sm:divide-x sm:divide-line" role="list">
        {PATHS.map((p) => (
          <Link key={p.id} href={`/stories/new?as=${p.id}`} role="listitem" data-testid={`start-${p.id}`} className="group block px-1 py-6 hover:bg-card sm:px-6">
            <span className="block text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Act as</span>
            <span className="mt-1 block text-2xl font-bold tracking-tight">{p.label}</span>
            <span className="mt-1 block text-ink-soft">{p.lead}</span>
            <ol className="mt-4 space-y-1.5 text-sm">
              {p.steps.map((s, i) => (
                <li key={s} className="grid grid-cols-[1.5rem_1fr]"><span className="font-mono text-ink-soft tabular">{i + 1}</span>{s}</li>
              ))}
            </ol>
            <span className="mt-5 inline-block rounded-full bg-green-500 px-5 py-2 font-semibold text-ink group-hover:bg-green-600">Start as {p.label === "RECAP team" ? "RECAP" : "a member"}</span>
          </Link>
        ))}
      </div>
      <p className="mt-6 text-sm text-ink-soft">
        Or look around: <Link href="/week" className="underline">stories in progress</Link> · <Link href="/overview" className="underline">every organisation</Link> · <Link href="/demo" className="underline">a finished example</Link>
      </p>
      {env.openDemo && (
        <p className="mt-8 border-l-4 border-ochre pl-3 text-sm text-ink-soft" data-testid="open-demo-note">
          This is an open demo with no sign-in. Everyone shares one demo account, so other visitors can see what you add. Please use only made-up or consented material. New stories and first cuts are limited each day.
        </p>
      )}
    </main>
  );
}
