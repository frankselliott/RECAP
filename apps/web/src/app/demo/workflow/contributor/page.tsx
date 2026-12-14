import type { Metadata } from "next";
import { SHOT_LIBRARY, type ShotTypeId } from "@studio/core";
import { ContributorAssignment, type ShotCardData } from "@/app/c/[token]/assignment";
import { loadDemo } from "@/lib/demo";

export const metadata: Metadata = { title: "Contributor assignment (simulated)" };
export const dynamic = "force-static";

/** The real contributor screen with uploads switched off: files never leave the visitor's device. */
export default async function SimulatedContributor() {
  const d = await loadDemo();
  if (!d) return <p>The demo story has not been built yet.</p>;
  const b = d.brief;
  const cards: ShotCardData[] = b.shots.map((s) => {
    const lib = SHOT_LIBRARY[s.shotType as ShotTypeId];
    return {
      id: s.id,
      key: s.id,
      shotType: s.shotType,
      status: s.status,
      waived: false,
      title: lib.title,
      diagram: lib.diagram,
      whatToFilm: s.whatToFilm,
      why: s.editorialPurpose,
      duration: lib.durationSec,
      framing: lib.framing,
      audio: lib.audio,
      tips: [...lib.tips],
      alternatives: lib.alternatives,
      technical: lib.technical,
      questions: s.shotType.includes("interview") ? b.interviewQuestions.filter((q) => s.supportsQuestionIds.includes(q.id)).map((q) => ({ id: q.id, question: q.question, followUps: q.followUps })) : [],
    };
  });
  return (
    <div className="-mx-5 -my-8">
      <ContributorAssignment
        token="demo"
        simulate
        associationName={d.association.name}
        illustrative
        brandColour="#113D4B"
        title={d.title}
        summary={b.summary}
        safety={b.safetyAndPermissions}
        cards={cards}
        initialMedia={[]}
        initialLinks={[]}
        submittedAt={null}
        lastJobStatus={null}
      />
    </div>
  );
}
