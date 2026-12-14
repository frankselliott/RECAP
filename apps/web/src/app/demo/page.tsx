import Link from "next/link";
import { demoFile, loadDemo } from "@/lib/demo";

export const dynamic = "force-static";

export default async function DemoHome() {
  const d = await loadDemo();
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">From a story idea to a film an association can post</h1>
        <p className="mt-3 max-w-2xl text-ink-soft">
          Story Studio turns a story idea into a filming brief, a phone link for the people on site, an automatic branded first cut, and an approved publication package. Two ways to look, no account needed:
        </p>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Link href="/demo/story" className="group block border-t border-line py-5 hover:border-ink">
          <div className="mb-4 flex aspect-video w-full flex-col justify-between rounded-full bg-night-900 p-5 text-white" aria-hidden>
            <p className="text-xs uppercase tracking-wide opacity-70">{d?.association.name ?? "Example association"}</p>
            <p className="text-2xl font-bold tracking-tight leading-tight">{d?.title ?? "A completed story"}</p>
            <p className="flex flex-wrap gap-1.5 text-xs">{["Brief", "Filming", "First cut", "Sign-off", "Package"].map((s) => <span key={s} className="rounded-full bg-white/15 px-2 py-0.5">✓ {s}</span>)}</p>
          </div>
          <p className="text-xs font-medium uppercase tracking-wide text-ok">Completed example · ready now</p>
          <h2 className="mt-1 text-xl font-bold tracking-tight group-hover:underline">Watch a completed story</h2>
          <p className="mt-2 text-sm text-ink-soft">The finished film, the original brief, the footage that was supplied, the fact check, every version, the sign-off and the publication package.</p>
        </Link>
        <Link href="/demo/workflow" className="group block border-t border-line py-5 hover:border-ink">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={demoFile("screens/contributor-phone.jpg")} alt="" className="mb-4 aspect-video w-full rounded border border-line object-cover object-[50%_62%]" />
          <p className="text-xs font-medium uppercase tracking-wide text-ochre-ink">Simulated · nothing is uploaded</p>
          <h2 className="mt-1 text-xl font-bold tracking-tight group-hover:underline">Experience the workflow</h2>
          <p className="mt-2 text-sm text-ink-soft">Open the contributor&apos;s phone assignment and try it, then walk through the editorial review exactly as the team sees it.</p>
        </Link>
      </div>
      <section aria-labelledby="kinds" className="border-t border-line py-5 text-sm">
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
      </section>
    </div>
  );
}
