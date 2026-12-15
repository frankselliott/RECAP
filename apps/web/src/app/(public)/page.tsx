import type { Metadata } from "next";
import Link from "next/link";
import { btnPrimary, btnSecondary, kicker } from "@/components/public-chrome";
import { clock, loadSample, sampleFile } from "@/lib/sample";

export const metadata: Metadata = { title: { absolute: "Story Studio: from local footage to a finished story" } };
export const dynamic = "force-static";

const WEEK: Array<[string, string, string]> = [
  ["Mon", "Agree the story", "The editor and the association pick the story and its angle. Story Studio drafts the brief."],
  ["Tue", "Brief the people filming", "One link goes to the association's officer or local crew."],
  ["Wed", "Footage comes in", "Clips arrive from the phone or the crew and are checked as they land."],
  ["Thu", "Review the first cut", "The editor fixes captions, swaps shots and checks facts. The association signs off."],
  ["Fri", "Publish", "The association posts the film, article and social posts from its own accounts."],
];

/**
 * The front door. In ten seconds: what it does, who it is for, what it produces, why RECAP might
 * care, and one obvious next step. Everything after the first screen is for people who want more.
 */
export default async function Home() {
  const s = await loadSample();
  const filmLen = s ? s.cut.webCopyTrimmedAtSec ?? s.cut.soundSec : 0;
  return (
    <>
      <section className="border-b border-line bg-card">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-center">
          <div>
            <p className={kicker}>For renewable energy associations across Asia-Pacific</p>
            <h1 className="mt-2 text-4xl font-bold leading-[1.05] tracking-tight sm:text-5xl" data-testid="headline">From local footage to a finished story.</h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-soft">
              An association&apos;s own people film on a phone, guided shot by shot. Story Studio turns the footage into a branded video, a written story and social posts, and an editor checks every step before anything is published.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/sample" className={btnPrimary} data-testid="cta-sample">Try a sample story</Link>
              <Link href="/how-it-works" className={btnSecondary}>How it works</Link>
            </div>
            <p className="mt-5 max-w-xl text-sm text-ink-soft" data-testid="disclosure">
              An independent working prototype, built in response to RECAP&apos;s communications pilot. It is not a RECAP product, and RECAP has not reviewed it.
            </p>
          </div>
          {s && (
            <figure>
              <video src={sampleFile(s.files_.film16x9)} poster={sampleFile("poster.jpg")} controls playsInline preload="none" className="aspect-video w-full bg-night-950" aria-label={`Sample film: ${s.title}`} />
              <figcaption className="mt-2 text-sm text-ink-soft">
                <span className="font-semibold text-ink">{s.title}</span> · {titleCase(s.association)}, {titleCase(s.country)} · first cut, {clock(filmLen)}.{" "}
                Illustrative: a fictional technician, a synthetic voice and stand-in footage, made by the real pipeline. <Link href="/sample" className="underline">See how it was made</Link>
              </figcaption>
            </figure>
          )}
        </div>
      </section>

      {s && (
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6" aria-labelledby="in-out">
          <h2 id="in-out" className="text-2xl font-bold tracking-tight sm:text-3xl">What goes in, and what comes out</h2>
          <div className="mt-6 grid border-y border-line md:grid-cols-2 md:divide-x md:divide-line">
            <div className="py-6 md:pr-8">
              <p className={kicker}>The association sends</p>
              <ul className="mt-3 space-y-3">
                <li className="grid grid-cols-[3rem_1fr] gap-3"><span className="font-mono text-2xl tabular">1</span><span><strong>story idea</strong>, in a few lines: a technician who keeps solar pumps running.</span></li>
                <li className="grid grid-cols-[3rem_1fr] gap-3"><span className="font-mono text-2xl tabular">{s.questions.length}</span><span><strong>interview answers</strong>, filmed on a phone with the questions Story Studio wrote.</span></li>
                <li className="grid grid-cols-[3rem_1fr] gap-3"><span className="font-mono text-2xl tabular">{s.files.length - 1}</span><span><strong>short clips</strong>: the pump, the fields, a technician&apos;s hands.</span></li>
              </ul>
              <div className="mt-5 grid grid-cols-3 gap-2" aria-hidden="true">
                {["file-pump-water-into-channel.jpg", "file-pump-solar-panels.jpg", "file-technician-hands-detail.jpg"].map((f) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={f} src={sampleFile(f)} alt="" className="aspect-video w-full object-cover" loading="lazy" />
                ))}
              </div>
            </div>
            <div className="border-t border-line py-6 md:border-t-0 md:pl-8">
              <p className={kicker}>Story Studio prepares, for the editor to check</p>
              <ul className="mt-3 divide-y divide-line">
                {[
                  ["A brief", "angle, questions, shot list and the facts to check"],
                  ["A film", "landscape and vertical, with captions, names on screen and a closing card"],
                  ["A written story", "built only from what was actually said"],
                  ["Social posts", "three lengths, nothing posted automatically"],
                  ["A checklist", "every figure that needs a source before sign-off"],
                ].map(([k, v]) => (
                  <li key={k} className="py-2"><strong>{k}</strong> <span className="text-ink-soft">· {v}</span></li>
                ))}
              </ul>
            </div>
          </div>
          <p className="mt-4"><Link href="/sample" className="font-semibold text-green-700 underline">Follow this story from idea to first cut →</Link></p>
        </section>
      )}

      <section className="border-y border-line bg-card" aria-labelledby="people">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-2">
          <div>
            <h2 id="people" className="text-2xl font-bold tracking-tight sm:text-3xl">People make the editorial calls</h2>
            <p className="mt-3 text-ink-soft">
              The software does the repetitive work: the shot list, matching clips to shots, the first cut, captions, branding and first drafts. That leaves the communications team more time for what needs judgement.
            </p>
          </div>
          <ol className="divide-y divide-line border-y border-line">
            {[
              ["Choose the story", "and the angle worth telling"],
              ["Coach the person filming", "with a brief they can follow on a phone"],
              ["Check every clip and fact", "before anyone approves"],
              ["Approve before publishing", "first the editor, then the association"],
            ].map(([k, v], i) => (
              <li key={k} className="grid grid-cols-[2rem_1fr] py-3"><span className="font-mono text-ink-soft tabular">{i + 1}</span><span><strong>{k}</strong> {v}</span></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6" aria-labelledby="week">
        <h2 id="week" className="text-2xl font-bold tracking-tight sm:text-3xl">A story a week, from any association</h2>
        <p className="mt-2 max-w-2xl text-ink-soft">The same steps work for an officer with one phone and for a professional crew, in Bangladesh, Vietnam or anywhere else. An example week:</p>
        <ol className="mt-5 grid border-y border-line sm:grid-cols-5 sm:divide-x sm:divide-line">
          {WEEK.map(([d, k, v]) => (
            <li key={d} className="border-b border-line py-4 sm:border-b-0 sm:px-4 sm:first:pl-0">
              <p className="font-mono text-sm text-ink-soft">{d}</p>
              <p className="mt-1 font-semibold">{k}</p>
              <p className="mt-1 text-sm text-ink-soft">{v}</p>
            </li>
          ))}
        </ol>
        <p className="mt-3 text-xs text-ink-soft">An example rhythm, not a schedule RECAP has adopted.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/sample/filming" className={btnSecondary}>Try the filming guide on your phone</Link>
          <Link href="/start" className={btnSecondary}>Start a story in the studio</Link>
        </div>
      </section>
    </>
  );
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()).replace("Spd", "SPD");
