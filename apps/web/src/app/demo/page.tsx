import Link from "next/link";
import { demoFile, loadDemo } from "@/lib/demo";

export const dynamic = "force-static";

export default async function DemoHome() {
  const d = await loadDemo();
  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-serif text-3xl">From a story idea to a film an association can post</h1>
        <p className="mt-3 max-w-2xl text-ink-soft">
          Story Studio turns a story idea into a filming brief, a phone link for the people on site, an automatic branded first cut, and an approved publication package. Two ways to look, no account needed:
        </p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Link href="/demo/story" className="group block rounded-lg border border-line bg-card p-5 hover:border-ink">
          {d && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={demoFile(d.files.poster)} alt="" className="mb-4 aspect-video w-full rounded object-cover" />
          )}
          <p className="text-xs font-medium uppercase tracking-wide text-ok">Completed example · ready now</p>
          <h2 className="mt-1 font-serif text-xl group-hover:underline">Watch a completed story</h2>
          <p className="mt-2 text-sm text-ink-soft">The finished film, the original brief, the footage that was supplied, the fact check, every version, the three approvals and the publication package.</p>
        </Link>
        <Link href="/demo/workflow" className="group block rounded-lg border border-line bg-card p-5 hover:border-ink">
          <div className="mb-4 flex aspect-video w-full items-center justify-center rounded bg-paper text-5xl" aria-hidden>📱</div>
          <p className="text-xs font-medium uppercase tracking-wide text-ochre-ink">Simulated · nothing is uploaded</p>
          <h2 className="mt-1 font-serif text-xl group-hover:underline">Experience the workflow</h2>
          <p className="mt-2 text-sm text-ink-soft">Open the contributor&apos;s phone assignment and try it, then walk through the editorial review exactly as the team sees it.</p>
        </Link>
      </div>
      <section aria-labelledby="kinds" className="rounded-lg border border-line bg-card p-5 text-sm">
        <h2 id="kinds" className="font-medium">What you are looking at</h2>
        <dl className="mt-3 grid gap-3 md:grid-cols-3">
          <div>
            <dt className="font-medium text-ok">Completed example</dt>
            <dd className="text-ink-soft">Made by the real pipeline beforehand and saved as static files. Nothing runs while you watch.</dd>
          </div>
          <div>
            <dt className="font-medium text-ochre-ink">Simulated demo</dt>
            <dd className="text-ink-soft">The real contributor screen, with uploads and processing switched off. Files stay on your device.</dd>
          </div>
          <div>
            <dt className="font-medium">Live processing</dt>
            <dd className="text-ink-soft">Only inside the signed-in editor app, for real stories. Not reachable from this demo.</dd>
          </div>
        </dl>
        <p className="mt-4 text-ink-soft">
          The footage is a computer voice over a test pattern, so the film looks technical on purpose. It stands in until an association supplies a real, consented story.
        </p>
      </section>
    </div>
  );
}
