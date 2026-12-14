import type { Metadata } from "next";
import { ConceptFooter, ConceptTag } from "@/components/concept";

export const metadata: Metadata = { title: "Mobile filming guide" };
export const dynamic = "force-static";

const TIPS: Array<[string, string]> = [
  ["Hold the phone sideways", "Landscape fills the film. We make the vertical version for social media from it."],
  ["Get the sound close", "Sound matters more than picture. Use a clip-on microphone, or hold the phone within an arm's length of the speaker."],
  ["Find a quiet spot for the interview", "Away from generators, traffic and wind. Turn off fans and radios nearby."],
  ["Face the light", "Stand the speaker facing a window or the open sky, never with a bright window behind them."],
  ["Keep it steady", "Use a tripod, or lean on something solid. Hold each shot for at least 10 seconds without moving."],
  ["Wipe the lens", "A thumbprint makes everything look hazy. A quick wipe with a soft cloth fixes it."],
  ["Set the camera to 1080p or 4K at 25 or 30 fps", "In the phone's camera settings. Leave stabilisation on."],
  ["Film the place first", "A wide shot that shows where the story happens, then closer shots of the work and the equipment."],
  ["Let people finish talking", "Wait two seconds after each answer before stopping. The edit needs the pause."],
  ["Ask before you film", "Everyone who appears must agree. Don't film private documents, screens or restricted areas, and never climb onto roofs."],
];

const KIT: Array<[string, string, string]> = [
  ["Clip-on (lavalier) microphone", "The single biggest improvement. Pick one that plugs into your phone's port or connects wirelessly to it.", "Essential"],
  ["Phone tripod with a clamp", "A small tripod with a phone clamp. Bendy legs help on uneven ground.", "Essential"],
  ["Power bank and cable", "Filming drains the battery fast, and uploads take power too.", "Essential"],
  ["Lens cloth", "A microfibre cloth for the lens.", "Essential"],
  ["Small LED light", "A pocket-sized light with adjustable brightness for indoor or evening interviews.", "Helpful"],
  ["Foam or fur windshield for the mic", "Cuts wind noise when filming outdoors.", "Helpful"],
  ["Free storage space", "Clear space on the phone before you start: 10 minutes of 4K video can take several gigabytes.", "Helpful"],
];

export default function MobileGuide() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-night-900 text-white">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-5 py-3">
          <span className="text-lg font-bold tracking-tight">Story Studio</span>
          <ConceptTag />
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-10">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Mobile filming guide</p>
        <h1 className="mt-1 text-4xl font-bold tracking-tight">Film a great story on your phone</h1>
        <p className="mt-3 max-w-[38rem] text-lg text-ink-soft">Ten habits and a little kit make phone footage good enough to publish. Your assignment link tells you exactly which shots to film.</p>

        <section className="mt-10" aria-labelledby="tips">
          <h2 id="tips" className="text-2xl font-semibold">Ten tips</h2>
          <ol className="mt-4 divide-y divide-line border-y border-line bg-card">
            {TIPS.map(([t, d], i) => (
              <li key={t} className="grid grid-cols-[48px_minmax(0,1fr)] gap-2 px-3 py-4">
                <span className="font-mono text-sm text-ink-soft tabular">{String(i + 1).padStart(2, "0")}</span>
                <span><span className="block font-semibold">{t}</span><span className="block text-ink-soft">{d}</span></span>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-10" aria-labelledby="kit">
          <h2 id="kit" className="text-2xl font-semibold">Kit worth buying</h2>
          <p className="mt-2 text-ink-soft">All of it is inexpensive and sold by many brands. Any reasonable option works; we don&apos;t recommend a particular one.</p>
          <ul className="mt-4 divide-y divide-line border-y border-line bg-card">
            {KIT.map(([t, d, tag]) => (
              <li key={t} className="flex flex-wrap items-start justify-between gap-2 px-3 py-4">
                <span className="min-w-0 flex-1"><span className="block font-semibold">{t}</span><span className="block text-ink-soft">{d}</span></span>
                <span className={`flex items-center gap-1.5 rounded-full bg-paper px-2 py-0.5 text-xs ${tag === "Essential" ? "" : "text-ink-soft"}`}><span aria-hidden className={`inline-block h-2 w-2 rounded-full ${tag === "Essential" ? "bg-green-500" : "bg-night-300"}`} />{tag}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-10 border-l-4 border-green-500 bg-card p-4" aria-labelledby="upload">
          <h2 id="upload" className="font-semibold">When you upload</h2>
          <p className="mt-1 text-ink-soft">Open your assignment link on the phone, add each shot to its card, and keep the page open until every bar says it&apos;s done. If you lose signal, the upload carries on when you reconnect.</p>
        </section>
      </main>
      <ConceptFooter />
    </div>
  );
}
