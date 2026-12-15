import type { Metadata } from "next";
import Link from "next/link";
import { btnPrimary, btnSecondary } from "@/components/public-chrome";
import { clock, loadSample, sampleFile } from "@/lib/sample";

export const metadata: Metadata = { title: { absolute: "Story Studio: from local footage to a finished story" } };
export const dynamic = "force-static";

const STEPS = ["Pick a story", "Film it on a phone", "Get a first cut", "Check it and share it"];

/** The front door: what it is, one sample to watch, and where to go next. Detail lives on /sample and /how-it-works. */
export default async function Home() {
  const s = await loadSample();
  return (
    <section className="bg-card">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center">
        <div>
          <h1 className="text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl" data-testid="headline">From local footage to a finished story.</h1>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-soft">
            Someone at the association films on their phone. Story Studio turns it into a short film, captions and posts. An editor checks it before it goes out.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/sample" className={btnPrimary} data-testid="cta-sample">Try a sample story</Link>
            <Link href="/how-it-works" className={btnSecondary}>How it works</Link>
          </div>
          <p className="mt-5 max-w-xl text-sm text-ink-soft" data-testid="disclosure">
            An independent working prototype developed in response to RECAP&apos;s communications pilot. It is not a RECAP product, and RECAP has not commissioned or endorsed it.
          </p>
        </div>
        {s && (
          <figure>
            <video src={sampleFile(s.files_.film16x9)} poster={sampleFile("poster.jpg")} controls playsInline preload="none" className="aspect-video w-full bg-night-950" aria-label={`Sample film: ${s.title}`} />
            <figcaption className="mt-2 text-sm text-ink-soft">
              Sample: {s.title}, {clock(s.cut.soundSec)}. Hand-drawn over real places, with a fictional technician and a synthetic voice.
            </figcaption>
          </figure>
        )}
      </div>
      <ol className="mx-auto grid max-w-6xl grid-cols-2 border-t border-line px-4 sm:px-6 md:grid-cols-4" aria-label="How it works, in four steps">
        {STEPS.map((step, i) => (
          <li key={step} className="py-4 pr-4 text-sm"><span className="font-mono text-ink-soft">{i + 1}</span> <span className="font-semibold">{step}</span></li>
        ))}
      </ol>
    </section>
  );
}
