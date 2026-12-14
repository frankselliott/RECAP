import type { Metadata } from "next";
import Link from "next/link";
import { demoFile, loadDemo } from "@/lib/demo";

export const metadata: Metadata = { title: "Experience the workflow" };
export const dynamic = "force-static";

const STEPS: { n: number; who: string; what: string; see?: [string, string] }[] = [
  { n: 1, who: "Association or RECAP editor", what: "Describes the story idea in a short form. Story Studio writes a brief: central question, interview questions and only the shots the story needs. An editor approves it.", see: ["brief", "See the brief"] },
  { n: 2, who: "Member on site, on a phone", what: "Opens a private link (no app, no account). Each shot comes with a diagram, how long to film, and why it matters. Uploads resume after a dropped signal. Each clip is checked for length, sound and light straight away." },
  { n: 3, who: "Story Studio, automatically", what: "Transcribes the interview, picks complete statements that answer the central question, lays supporting shots over the words they illustrate, and renders branded landscape and vertical films with captions. Anything the speaker says that conflicts with the brief is flagged.", see: ["film", "Watch the film"] },
  { n: 4, who: "RECAP editor", what: "Watches the first cut, leaves timecoded notes, confirms flagged facts, and makes focused fixes (a misheard word, a speaker's name, a weak opening) without anyone filming again.", see: ["review", "See the fact check and versions"] },
  { n: 5, who: "Association reviewer", what: "Signs off the same version the editor approved. The featured organisation already agreed at filming; if it asks to see the film, it gets its own expiring link with no account. A change sends it back.", see: ["review", "See the sign-off"] },
  { n: 6, who: "Association", what: "Downloads the package: films, subtitles, story sheet, written story and social post drafts in the speaker's own words. Nothing is posted automatically.", see: ["package", "See the package"] },
];

export default async function Workflow() {
  const d = await loadDemo();
  return (
    <div className="space-y-10">
      <header>
        <p className="text-xs font-medium uppercase tracking-wide text-ochre-ink">Simulated · nothing is uploaded or processed</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Experience the workflow</h1>
        <p className="mt-2 max-w-2xl text-ink-soft">Six steps from idea to package. Try step 2 yourself on your phone. Each of the other steps links to that part of the completed example, made by the same pipeline.</p>
      </header>

      <section aria-labelledby="phone" className="grid items-start gap-6 border-t border-line py-5 md:grid-cols-[1fr_260px]">
        <div>
          <h2 id="phone" className="text-2xl font-bold tracking-tight">Try the contributor&apos;s phone assignment</h2>
          <p className="mt-2 text-ink-soft">This is the real screen a member gets, with uploads switched off. Pick any video or photo from your phone: you&apos;ll see progress, the automatic check and the &ldquo;finished&rdquo; step. Your files stay on your device.</p>
          <Link href="/demo/workflow/contributor" className="mt-4 inline-block rounded-full bg-night-900 px-5 py-3 font-medium text-white">Open the assignment</Link>
          <p className="mt-3 text-sm text-ink-soft">On a computer? Open this page on a phone, or narrow the window.</p>
        </div>
        {d && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={demoFile("screens/contributor-phone.jpg")} alt="The contributor assignment on a phone: the story summary, progress on essential shots and the first shot card." className="mx-auto w-56 rounded-xl border border-line shadow" />
        )}
      </section>

      <section aria-labelledby="steps">
        <h2 id="steps" className="text-2xl font-bold tracking-tight">The six steps</h2>
        <ol className="mt-4 space-y-4">
          {STEPS.map((s) => (
            <li key={s.n} className="flex gap-4 border-t border-line py-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink text-sm font-medium text-white" aria-hidden>{s.n}</span>
              <div>
                <p className="font-medium">{s.who}</p>
                <p className="mt-1 text-sm text-ink-soft">{s.what}</p>
                {s.see ? (
                  <Link href={`/demo/story#${s.see[0]}`} className="mt-2 inline-block text-sm underline">{s.see[1]} →</Link>
                ) : (
                  <Link href="/demo/workflow/contributor" className="mt-2 inline-block text-sm underline">Try it yourself →</Link>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {d && (
        <section aria-labelledby="editorial">
          <h2 id="editorial" className="text-2xl font-bold tracking-tight">The editorial process, as the team sees it</h2>
          <p className="mt-2 text-sm text-ink-soft">Screens from the signed-in editor app, captured from the run that made the completed example. Editors sign in; this demo cannot reach that app.</p>
          <div className="mt-4 space-y-6">
            {[
              ["review.jpg", "Review page: the film with timecoded notes, the fact check confirmed by an editor, the two sign-offs and the version history."],
              ["stories.jpg", "Stories screen: what each story needs next, with budget, time and outcome tracking and a CSV and monthly report export."],
            ].map(([f, cap]) => (
              <figure key={f}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={demoFile(`screens/${f}`)} alt={cap} className="w-full rounded-lg border border-line" />
                <figcaption className="mt-2 text-sm text-ink-soft">{cap}</figcaption>
              </figure>
            ))}
          </div>
          <p className="mt-6"><Link href="/demo/story" className="underline">See the finished result: watch the completed story →</Link></p>
        </section>
      )}
    </div>
  );
}
