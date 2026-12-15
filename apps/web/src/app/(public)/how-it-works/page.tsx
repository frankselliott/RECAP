import type { Metadata } from "next";
import Link from "next/link";
import { btnPrimary, btnSecondary, kicker } from "@/components/public-chrome";

export const metadata: Metadata = { title: "How it works" };
export const dynamic = "force-static";

const STEPS = [
  {
    n: 1,
    title: "Find the story",
    who: "An association, or RECAP's editor",
    people: "Say what happened, who could speak about it, and what you want to make: a film, social posts, a web story or a media release.",
    software: "Turns those few lines into a brief: the question the story answers, why it matters, interview questions, a shot list, facts to check and safety notes. It uses what it knows about the organisation, and says what it doesn't know.",
    check: "The editor reads and edits the brief before anyone films.",
  },
  {
    n: 2,
    title: "Film it locally",
    who: "Whoever is there: a member of staff with a phone, or a crew",
    people: "Open one link. Film each shot it asks for, record the interview, and upload. No app or account.",
    software: "Shows each shot with a framing sketch, how long to film and why it's needed, and counts what has arrived. Each clip is checked for sound, light and length, with plain advice if it needs another take.",
    check: "Received is not the same as accepted: the editor still watches every clip.",
  },
  {
    n: 3,
    title: "Create the content",
    who: "Story Studio, overseen by the editor",
    people: "Nothing to do but wait a few minutes.",
    software: "Transcribes the interview, chooses whole sentences that answer the brief, lays the association's footage over them, and adds captions, names and a closing card, landscape and vertical. Drafts a written story and social posts from the same quotes. Checks the footage fits the story first, and holds the cut if it doesn't.",
    check: "Every quote is something the person really said. Nothing is invented, and figures are flagged until a person confirms them.",
  },
  {
    n: 4,
    title: "Review and share",
    who: "RECAP's editor, then the association",
    people: "The editor watches the cut, fixes captions, replaces pictures and confirms facts, then approves. The association approves in the studio, or the editor records their answer from email or WhatsApp.",
    software: "Makes each new version in minutes and keeps every version. After both approvals, puts the films, captions, article and posts in one package.",
    check: "Nothing is published automatically. The association posts from its own accounts.",
  },
];

const WEEK = [
  ["Monday", "Story chosen", "An association suggests a story; RECAP's editor approves the brief."],
  ["Tuesday", "Filming link sent", "The person on site gets the shot list and interview questions."],
  ["Wednesday", "Footage in", "Clips upload from a phone. Story Studio checks each one."],
  ["Thursday", "First cut and review", "The editor reviews, corrects and makes the next version. The association approves."],
  ["Friday", "Published", "The association shares the film, posts and article on its own channels."],
] as const;

const STATUS = [
  { what: "Brief from a few lines, filming link, clip checks, first cut, revisions, captions, package", state: "Working", note: "In the studio now. In the open demo, new stories and first cuts are limited each day." },
  { what: "Sample story on this site", state: "Snapshot", note: "A copy of a real run, with a fictional technician, a synthetic voice, and drawings over openly licensed stills in place of footage. Visitors start no processing." },
  { what: "Filming guide on this site", state: "Uploads off", note: "The real contributor screen. Clips you pick stay on your device." },
  { what: "Branded social cards from Canva", state: "Built, off in the demo", note: "Uses each association's own Canva template once a person has checked it. Needs a Canva account, so it is closed here." },
  { what: "Captions in the story's language", state: "Working, needs a fluent check", note: "Machine-translated and marked for a fluent speaker to check before approval." },
  { what: "Reach and results after publishing", state: "Partly built", note: "The story page has a place to record results. Nothing is collected automatically." },
  { what: "Publishing to social accounts", state: "Not built, on purpose", note: "Associations publish from their own accounts." },
] as const;

/** How it works: the four steps, who does what, an example week, and what is real today. */
export default function HowItWorks() {
  return (
    <div>
      <header className="border-b border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 pt-8 pb-8 sm:px-6">
          <p className={kicker}>How it works</p>
          <h1 className="mt-2 max-w-3xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">Four steps, with people deciding at each one.</h1>
          <p className="mt-3 max-w-3xl text-lg text-ink-soft">
            Associations know their stories but rarely have a video team. Story Studio does the slow, repetitive parts of production so an editor can spend their time on judgement: what the story is, whether it&apos;s accurate, and whether it&apos;s ready.
          </p>
        </div>
      </header>

      <section aria-labelledby="steps-h" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <h2 id="steps-h" className="sr-only">The four steps</h2>
        <ol className="divide-y divide-line border-y border-line" data-testid="steps">
          {STEPS.map((s) => (
            <li key={s.n} className="grid gap-x-8 gap-y-3 py-6 lg:grid-cols-[14rem_1fr_1fr]">
              <div>
                <p className="font-mono text-sm text-ink-soft">Step {s.n}</p>
                <h3 className="text-xl font-bold tracking-tight">{s.title}</h3>
                <p className="mt-1 text-sm text-ink-soft">{s.who}</p>
              </div>
              <div>
                <p className={kicker}>People</p>
                <p className="mt-1">{s.people}</p>
              </div>
              <div>
                <p className={kicker}>Story Studio</p>
                <p className="mt-1">{s.software}</p>
                <p className="mt-2 border-l-4 border-green-500 pl-3 text-sm font-semibold">{s.check}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 flex flex-wrap gap-3">
          <Link href="/sample" className={btnPrimary}>See all four steps in one story</Link>
          <Link href="/sample/filming" className={btnSecondary}>Try the filming guide</Link>
        </p>
      </section>

      <section aria-labelledby="week-h" className="border-y border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <h2 id="week-h" className="text-2xl font-bold tracking-tight">An example week</h2>
          <p className="mt-1 max-w-3xl text-ink-soft">One way a story a week could run across RECAP&apos;s associations. It is an illustration, not a schedule RECAP has adopted.</p>
          <ol className="mt-5 grid border-y border-line sm:grid-cols-5 sm:divide-x sm:divide-line">
            {WEEK.map(([day, what, detail]) => (
              <li key={day} className="border-b border-line py-4 sm:border-b-0 sm:px-4 sm:first:pl-0">
                <p className="font-mono text-xs uppercase text-ink-soft">{day}</p>
                <p className="mt-1 font-bold">{what}</p>
                <p className="mt-1 text-sm text-ink-soft">{detail}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="many-h" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 id="many-h" className="text-2xl font-bold tracking-tight">Many associations, one process</h2>
            <p className="mt-2 text-ink-soft">Each association keeps its own profile: what it does, its products and markets, the languages its stories go out in, and its brand. Briefs stay in English for the editor; interviews are transcribed in the speaker&apos;s language, and captions are translated and marked for a fluent check.</p>
            <ul className="mt-4 divide-y divide-line border-y border-line text-sm">
              <li className="flex justify-between gap-4 py-2"><span><strong>SPD Energy</strong>, Bangladesh</span><span className="text-ink-soft">Bangla and English</span></li>
              <li className="flex justify-between gap-4 py-2"><span><strong>Stride</strong>, Vietnam</span><span className="text-ink-soft">Vietnamese and English</span></li>
            </ul>
            <p className="mt-2 text-xs text-ink-soft">Real RECAP partners, described from public information only. Neither has reviewed or endorsed this prototype.</p>
          </div>
          <div>
            <h2 className="text-2xl font-bold tracking-tight">What it is for</h2>
            <p className="mt-2 text-ink-soft">The outputs are films, posts and articles. The point is what they do: show investors, governments and communities that the energy transition in Asia-Pacific is being built by local people, with evidence from the places it is happening.</p>
            <p className="mt-2 text-ink-soft">A steady supply of checked, consented stories from many countries is hard to produce by hand. That is the gap Story Studio is built for.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="status-h" className="border-t border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <h2 id="status-h" className="text-2xl font-bold tracking-tight">What works today</h2>
          <p className="mt-1 max-w-3xl text-ink-soft">A working prototype, not a finished product. This is exactly what is real.</p>
          <div className="mt-5 overflow-x-auto" tabIndex={0} role="region" aria-label="What works today, as a table">
            <table className="w-full min-w-[36rem] border-y border-line text-left text-sm" data-testid="status-table">
              <thead><tr className="border-b border-line"><th scope="col" className="py-2 pr-4 font-semibold">Part</th><th scope="col" className="py-2 pr-4 font-semibold">State</th><th scope="col" className="py-2 font-semibold">What that means</th></tr></thead>
              <tbody className="divide-y divide-line">
                {STATUS.map((r) => (
                  <tr key={r.what}><td className="py-2 pr-4 align-top">{r.what}</td><td className="whitespace-nowrap py-2 pr-4 align-top font-semibold">{r.state}</td><td className="py-2 align-top text-ink-soft">{r.note}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-6"><Link href="/start" className={btnPrimary}>Open the studio</Link></p>
        </div>
      </section>
    </div>
  );
}
