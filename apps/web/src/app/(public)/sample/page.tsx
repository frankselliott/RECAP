import type { Metadata } from "next";
import Link from "next/link";
import { socialCopy, writtenStory } from "@studio/core";
import { btnPrimary, btnSecondary, kicker } from "@/components/public-chrome";
import { SamplePlayer, SeekTo } from "@/components/sample-player";
import { clock, CREDITS, loadSample, PURPOSE, RECEIVED, REVIEW_NOTES, sampleFile } from "@/lib/sample";

export const metadata: Metadata = { title: "Sample story: the technicians keeping Bangladesh's solar pumps running" };
export const dynamic = "force-static";

const STAGES = ["Brief", "Filming", "First cut", "Sign-off", "Package"] as const;
const name = (s: string) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()).replace("Spd", "SPD");

/**
 * One story, followed from the association's few lines to the first cut, with every piece
 * traceable to where it came from. It is a snapshot of a real run on the live site; the people,
 * voice and footage are stand-ins, and the page says so once, plainly, near the top.
 */
export default async function SampleStory() {
  const s = await loadSample();
  if (!s) return <p className="mx-auto max-w-3xl px-4 py-12">The sample story hasn&apos;t been exported yet.</p>;
  const c = s.cut;
  const assoc = name(s.association);
  const chapters = c.excerpts.map((e) => ({ at: e.filmAt, label: PURPOSE[e.purpose] ?? e.purpose, text: e.text }));
  const essentialIn = s.shotStatus.filter((x) => x.status.startsWith("essential")).filter((x) => x.received).length;
  const essentialAll = s.shotStatus.filter((x) => x.status.startsWith("essential")).length;
  const shotsIn = s.shotStatus.filter((x) => x.received).length;
  const writeup = { title: s.title, associationName: assoc, summary: s.summary.split(/(?<=\.)\s+/).filter((x) => !/illustrative|fictional|synthetic/i.test(x)).join(" "), lines: c.excerpts.map((e) => ({ text: e.text, speaker: c.speaker.name ?? undefined, role: c.speaker.role ?? undefined, purpose: e.purpose === "advice" ? "practical-advice" : e.purpose })), callToAction: { title: c.endCard.title ?? "", ...(c.endCard.subtitle ? { subtitle: c.endCard.subtitle } : {}) }, illustrative: true };
  const article = writtenStory(writeup);
  const posts = socialCopy(writeup);
  const at = 2; // stage index: first cut
  const taken = new Date(s.takenAt).toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });

  return (
    <article>
      {/* ---- headline */}
      <header className="border-b border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 pt-8 pb-6 sm:px-6">
          <p className={kicker}>Sample story · {assoc} · {name(s.country)}</p>
          <h1 className="mt-2 max-w-4xl text-3xl font-bold leading-tight tracking-tight sm:text-5xl">{s.title}</h1>
          <p className="mt-3 max-w-3xl text-lg text-ink-soft">{s.centralQuestion}</p>
          <ol className="mt-5 flex flex-wrap gap-x-1 gap-y-2 text-xs font-semibold uppercase tracking-[0.08em]" aria-label="Where this story is">
            {STAGES.map((st, i) => (
              <li key={st} className={`px-2.5 py-1 ${i < at ? "text-ink-soft" : i === at ? "bg-green-500 text-ink" : "text-ink-soft"}`} aria-current={i === at ? "step" : undefined}>
                {i < at ? "✓ " : ""}{st}{i === at ? " · with the editor" : ""}
              </li>
            ))}
          </ol>
          <p className="mt-4 max-w-3xl border-l-4 border-ochre pl-3 text-sm" data-testid="sample-disclosure">
            <strong>Made by the real pipeline, with stand-ins.</strong> The technician is fictional, his voice is synthetic and the footage is openly licensed stand-in material, some of it filmed outside Bangladesh. Everything else on this page is what Story Studio produced on the live site, copied on {taken}. SPD Energy hasn&apos;t reviewed it. <a href="#credits" className="underline">Footage credits</a>
          </p>
          <nav aria-label="On this page" className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <a href="#film" className="underline">The first cut</a>
            <a href="#sent" className="underline">What the association sent</a>
            <a href="#prepared" className="underline">What Story Studio prepared</a>
            <a href="#editor" className="underline">What the editor decides</a>
          </nav>
        </div>
      </header>

      {/* ---- 1. the film */}
      <section id="film" aria-labelledby="film-h" className="mx-auto max-w-6xl scroll-mt-4 px-4 py-10 sm:px-6">
        <h2 id="film-h" className="text-2xl font-bold tracking-tight">The first cut</h2>
        <p className="mt-1 max-w-3xl text-ink-soft">
          {c.excerpts.length} whole sentences from a {s.questions.length}-question phone interview, chosen against the brief, with the association&apos;s clips laid over them. Press any line to hear it.
        </p>
        <div className="mt-5">
          <SamplePlayer landscape={sampleFile(s.files_.film16x9)} vertical={s.files_.film9x16 ? sampleFile(s.files_.film9x16) : null} poster={sampleFile("poster.jpg")} title={s.title} endsAt={c.webCopyTrimmedAtSec} chapters={chapters} />
        </div>
        {c.webCopyTrimmedAtSec != null && (
          <p className="mt-3 max-w-3xl text-sm text-ink-soft" data-testid="trim-note">
            This copy stops at {clock(c.webCopyTrimmedAtSec)}. On the live site the picture of this first cut ran out {Math.round(c.soundSec - c.webCopyTrimmedAtSec)} seconds before the sound, so the last answer and the closing card were never seen. Reviewing it found the fault, which is now fixed; version 2 will replace this copy.
          </p>
        )}
      </section>

      {/* ---- 2. inputs */}
      <section id="sent" aria-labelledby="sent-h" className="scroll-mt-4 border-y border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <h2 id="sent-h" className="text-2xl font-bold tracking-tight">What the association sent</h2>
          <p className="mt-1 max-w-3xl text-ink-soft">
            One person with a phone and a link. {essentialIn} of {essentialAll} essential shots and {shotsIn} of {s.shotStatus.length} shots on the list arrived, as {s.files.length} files. Each one is shown where it ends up in the film.
          </p>
          <ul className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-3" data-testid="received-files">
            {RECEIVED.filter((r) => s.files.includes(r.file)).map((r) => (
              <li key={r.file}>
                {r.still ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={sampleFile(r.still)} alt={`Frame from ${r.file}: ${r.what}`} className="aspect-video w-full object-cover" />
                ) : (
                  <div className="flex aspect-video w-full items-center justify-center border border-dashed border-line text-sm text-ink-soft">Received, not used</div>
                )}
                <p className="mt-2 break-all font-mono text-xs text-ink-soft">{r.file}</p>
                <p className="text-sm font-semibold leading-snug sm:text-base">{r.what}</p>
                <p className="text-sm text-ink-soft">Fills the shot: {r.shot}</p>
                {r.at != null && <SeekTo at={r.at} className="mt-1 text-sm font-semibold text-green-700 underline">See it in the film at {clock(r.at)}</SeekTo>}
              </li>
            ))}
          </ul>
          <div className="mt-8 grid gap-8 md:grid-cols-2">
            <details className="border-t-2 border-ink pt-3">
              <summary className="cursor-pointer font-semibold">The {s.questions.length} interview questions</summary>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">{s.questions.map((q) => <li key={q}>{q}</li>)}</ol>
            </details>
            <details className="border-t-2 border-ink pt-3">
              <summary className="cursor-pointer font-semibold">The shot list: {shotsIn} of {s.shotStatus.length} received</summary>
              <ul className="mt-2 divide-y divide-line text-sm">
                {s.shotStatus.map((x, i) => (
                  <li key={`${x.title}-${i}`} className="flex justify-between gap-3 py-1.5">
                    <span>{x.received ? "✓" : "○"} {x.title}</span>
                    <span className="text-ink-soft">{x.status.replace(" · 1 clip", "").replace("not yet filmed", "not filmed")}</span>
                  </li>
                ))}
              </ul>
            </details>
          </div>
          <p className="mt-6"><Link href="/sample/filming" className={btnPrimary}>Open the filming guide they used</Link></p>
        </div>
      </section>

      {/* ---- 3. outputs */}
      <section id="prepared" aria-labelledby="prepared-h" className="mx-auto max-w-6xl scroll-mt-4 px-4 py-10 sm:px-6">
        <h2 id="prepared-h" className="text-2xl font-bold tracking-tight">What Story Studio prepared</h2>
        <p className="mt-1 max-w-3xl text-ink-soft">Drafts for people to check. Story Studio doesn&apos;t invent quotes, figures or outcomes: if nobody said it or sourced it, it isn&apos;t in the drafts.</p>

        <div className="mt-6 grid gap-x-10 gap-y-8 lg:grid-cols-2">
          <div>
            <h3 className="border-t-2 border-ink pt-3 text-lg font-bold">The brief, written before anyone filmed</h3>
            <dl className="mt-3 space-y-3 text-sm">
              <div><dt className={kicker}>Why it matters</dt><dd className="mt-0.5">{s.whyItMatters}</dd></div>
              <div><dt className={kicker}>Angle</dt><dd className="mt-0.5">{s.angle}</dd></div>
            </dl>
          </div>
          <div>
            <h3 className="border-t-2 border-ink pt-3 text-lg font-bold">Facts to check before anyone approves</h3>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">{s.factsToCheck.slice(0, 4).map((f) => <li key={f}>{f}</li>)}</ul>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-ink-soft">{s.factsToCheck.length - 4} more, and {s.unknowns.length} things nobody knows yet</summary>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">{s.factsToCheck.slice(4).map((f) => <li key={f}>{f}</li>)}</ul>
              <p className="mt-3 font-semibold">Still unknown</p>
              <ul className="mt-1 list-disc space-y-1.5 pl-5">{s.unknowns.map((f) => <li key={f}>{f}</li>)}</ul>
            </details>
          </div>
        </div>

        <div className="mt-10 grid gap-x-10 gap-y-8 lg:grid-cols-2" data-testid="package-drafts">
          <div>
            <h3 className="border-t-2 border-ink pt-3 text-lg font-bold">Written story draft</h3>
            <p className="mt-1 text-sm text-ink-soft">Made by the package step from the quotes in this cut. In the studio it appears after sign-off; it&apos;s shown early here.</p>
            <div className="mt-3 max-h-[28rem] overflow-y-auto border border-line bg-card p-4 text-sm leading-relaxed" tabIndex={0} aria-label="Written story draft">
              {article.split("\n").filter((l) => l.trim() && !l.startsWith("# ") && !l.startsWith("_")).map((l, i) => (
                <p key={i} className={`mb-3 ${l.startsWith("**") ? "font-semibold" : ""}`}>{l.replace(/\*\*/g, "")}</p>
              ))}
            </div>
          </div>
          <div>
            <h3 className="border-t-2 border-ink pt-3 text-lg font-bold">Social posts</h3>
            <p className="mt-1 text-sm text-ink-soft">For {assoc} to post from its own accounts. Nothing is posted automatically.</p>
            <ul className="mt-3 space-y-3">
              {posts.map((p) => (
                <li key={p.label} className="border border-line bg-card p-3 text-sm">
                  <p className="text-xs font-semibold text-ink-soft">{p.label} · {p.chars} characters</p>
                  <p className="mt-1 whitespace-pre-line">{p.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-10">
          <h3 className="border-t-2 border-ink pt-3 text-lg font-bold">One process, each association&apos;s own look</h3>
          <p className="mt-1 max-w-3xl text-sm text-ink-soft">
            Each association has a brand profile: colours, logo, fonts and caption style. In the studio, the social cards come from each association&apos;s own Canva template. Real partners such as {assoc} appear without their branding here, because they haven&apos;t agreed to its use. The two cards below are a browser preview using the brand colours of two fictional associations. They are not Canva exports.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2" data-testid="brand-preview">
            {[
              { org: "Coastal Renewables Network (fictional)", bg: "#EAF5F5", ink: "#113D4B" },
              { org: "Regional Clean Power Alliance (fictional)", bg: "#FBF1E8", ink: "#542C56" },
            ].map((b) => (
              <figure key={b.org} className="aspect-[4/5] max-w-sm" style={{ background: b.bg, color: b.ink }}>
                <div className="h-[38%]" style={{ background: b.ink }} />
                <blockquote className="p-5">
                  <p className="text-3xl font-bold leading-none" aria-hidden="true">&ldquo;</p>
                  <p className="mt-1 text-lg font-bold leading-snug">{c.excerpts.find((e) => e.purpose === "advice")?.text ?? c.excerpts[0]?.text}</p>
                  <footer className="mt-3 text-sm"><strong>{c.speaker.name}</strong><br /><span className="text-xs">{c.speaker.role}</span></footer>
                </blockquote>
                <figcaption className="sr-only">Quote card preview for {b.org}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* ---- 4. editor */}
      <section id="editor" aria-labelledby="editor-h" className="scroll-mt-4 border-y border-line bg-card">
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <h2 id="editor-h" className="text-2xl font-bold tracking-tight">What the editor decides</h2>
          <p className="mt-1 max-w-3xl text-ink-soft">Nothing leaves Story Studio until an editor and the association have both approved it. This first cut is waiting on the editor, who would deal with these first:</p>
          <ol className="mt-5 divide-y divide-line border-y border-line" data-testid="review-notes">
            {REVIEW_NOTES.map((n, i) => (
              <li key={i} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[5rem_1fr_1fr]">
                <span>{n.at != null ? <SeekTo at={n.at}>{clock(n.at)}</SeekTo> : <span className="text-sm text-ink-soft">Whole film</span>}</span>
                <span className="text-sm">{n.note}</span>
                <span className="text-sm font-semibold">{n.action}</span>
              </li>
            ))}
          </ol>
          <div className="mt-8 grid gap-8 md:grid-cols-2">
            <div>
              <h3 className="text-lg font-bold">Who signs off</h3>
              <ol className="mt-2 space-y-2 text-sm">
                <li className="grid grid-cols-[1.5rem_1fr]"><span className="font-mono">1</span><span><strong>RECAP editor</strong>: watches the cut, fixes captions, replaces pictures, confirms facts, then approves. <span className="text-ochre-ink font-semibold">Waiting now.</span></span></li>
                <li className="grid grid-cols-[1.5rem_1fr]"><span className="font-mono">2</span><span><strong>{assoc}</strong>: approves in the studio, or the editor records their answer from email or WhatsApp. No account needed.</span></li>
                <li className="grid grid-cols-[1.5rem_1fr]"><span className="font-mono">3</span><span><strong>Package</strong>: films, captions, article and posts in one download. The association publishes from its own accounts.</span></li>
              </ol>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-lg font-bold">Notes Story Studio wrote for the editor ({c.editorNotes.length})</summary>
              <p className="mt-2 text-ink-soft">Written with AI help when the cut was made. They point the editor at claims that need a source; the editor decides.</p>
              <ul className="mt-2 list-disc space-y-1.5 pl-5">{c.editorNotes.map((n) => <li key={n}>{n}</li>)}</ul>
            </details>
          </div>
        </div>
      </section>

      {/* ---- next */}
      <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <h2 className="text-2xl font-bold tracking-tight">Try it yourself</h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href="/sample/filming" className={btnPrimary}>Film like a contributor</Link>
          <Link href="/how-it-works" className={btnSecondary}>How a weekly cycle works</Link>
          <Link href="/start" className={btnSecondary}>Start your own story</Link>
        </div>
        <details id="credits" className="mt-10 scroll-mt-4 border-t border-line pt-4 text-sm">
          <summary className="cursor-pointer font-semibold">Footage credits and licences</summary>
          <p className="mt-2 text-ink-soft">Stand-in footage from Wikimedia Commons. None of it was filmed for SPD Energy or RECAP. The film adapts CC BY-SA 4.0 material and is shared under the same licence.</p>
          <ul className="mt-2 space-y-1.5">
            {CREDITS.map((cr) => (
              <li key={cr.url}><a href={cr.url} className="underline" rel="noreferrer">{cr.title}</a> · {cr.author} · {cr.licence} · <span className="text-ink-soft">{cr.usedFor}</span></li>
            ))}
          </ul>
          <p className="mt-3 text-ink-soft">Copied from the open demo: {c.versions[0] ?? "first cut"}.</p>
        </details>
      </section>
    </article>
  );
}
