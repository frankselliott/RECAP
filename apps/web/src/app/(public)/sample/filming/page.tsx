import type { Metadata } from "next";
import Link from "next/link";
import { SHOT_LIBRARY, type ShotTypeId } from "@studio/core";
import { ContributorAssignment, type ShotCardData } from "@/app/c/[token]/assignment";
import { loadSample } from "@/lib/sample";

export const metadata: Metadata = { title: "The filming guide (try it)" };
export const dynamic = "force-static";

const BY_TITLE = new Map(Object.values(SHOT_LIBRARY).map((t) => [t.title, t.id as ShotTypeId]));

/**
 * The real contributor screen for the sample story, with uploads switched off: a visitor can pick
 * clips on their own phone and see progress, checks and the finish, and nothing leaves the device.
 */
export default async function SampleFilming() {
  const s = await loadSample();
  if (!s) return <p className="mx-auto max-w-xl px-4 py-12">The sample story hasn&apos;t been exported yet.</p>;
  const cards: ShotCardData[] = s.shotsNeeded.map((shot, i) => {
    const id = BY_TITLE.get(shot.title) ?? "activity";
    const lib = SHOT_LIBRARY[id];
    const interview = id === "medium-interview";
    return {
      id: `s${i + 1}`,
      key: `s${i + 1}`,
      shotType: id,
      status: shot.priority === "essential" ? "essential" : shot.n >= 7 ? "optional" : "helpful",
      waived: false,
      title: lib.title,
      diagram: lib.diagram,
      whatToFilm: shot.whatToFilm.replace(/ In this illustrative version.*$/, ""),
      why: lib.whyUseful,
      duration: lib.durationSec,
      framing: lib.framing,
      audio: lib.audio,
      tips: [...lib.tips],
      alternatives: lib.alternatives,
      technical: lib.technical,
      questions: interview ? s.questions.map((q, k) => ({ id: `q${k + 1}`, question: q, followUps: [] })) : [],
    };
  });
  return (
    <div>
      <div className="border-b border-line bg-card">
        <p className="mx-auto max-w-xl px-5 py-3 text-sm" data-testid="filming-intro">
          This is the page the person filming opens from one link on their phone. Try it: <strong>nothing you pick is uploaded</strong>.{" "}
          <Link href="/sample" className="underline">Back to the sample story</Link>
        </p>
      </div>
      <ContributorAssignment
        token="sample"
        simulate
        associationName="SPD Energy"
        illustrative
        brandColour="#1d1760"
        title={s.title}
        summary={s.summary}
        safety={s.safety.filter((x) => x.startsWith("If a real version is filmed:")).map((x) => x.replace("If a real version is filmed: ", "")).map((x) => x.charAt(0).toUpperCase() + x.slice(1))}
        cards={cards}
        initialMedia={[]}
        initialLinks={[]}
        submittedAt={null}
        lastJobStatus={null}
      />
    </div>
  );
}
