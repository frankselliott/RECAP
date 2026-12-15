import type { Metadata } from "next";
import { SHOT_LIBRARY, StoryRequestSchema, voiceoverScript, type Brief, type ShotTypeId } from "@studio/core";
import { resolveLink } from "@/lib/contributor";
import { env } from "@/lib/env";
import { loadAssignment } from "@/lib/assignment";
import { ContributorAssignment, type ShotCardData } from "./assignment";

export const metadata: Metadata = { title: "Your filming assignment", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function ContributorPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await resolveLink(token);
  if (!ctx) {
    return (
      <main className="mx-auto max-w-lg px-5 py-16">
        <h1 className="text-2xl font-bold tracking-tight">This link is no longer active</h1>
        <p className="mt-3 text-ink-soft">It may have expired or been replaced. Please ask the person who sent it for a new link.</p>
      </main>
    );
  }
  const a = await loadAssignment(ctx);
  const brief = a.brief.content as Brief;
  const cards: ShotCardData[] = a.requirements.map((r) => {
    const lib = SHOT_LIBRARY[r.shot_type as ShotTypeId];
    return {
      id: r.id,
      key: r.key,
      shotType: r.shot_type,
      status: r.status,
      waived: !!r.waived_reason,
      title: lib.title,
      diagram: lib.diagram,
      whatToFilm: r.what_to_film,
      why: r.editorial_purpose,
      duration: lib.durationSec,
      framing: lib.framing,
      audio: lib.audio,
      tips: [...lib.tips],
      alternatives: lib.alternatives,
      technical: lib.technical,
      questions: r.shot_type.includes("interview") ? brief.interviewQuestions.filter((q) => r.supports_question_ids.includes(q.id)).map((q) => ({ id: q.id, question: q.question, followUps: q.followUps })) : [],
    };
  });
  const req = (a.story.request ?? {}) as { voiceover?: boolean; music?: boolean };
  const parsedReq = StoryRequestSchema.safeParse(a.story.request);
  const script = brief.voiceover ?? (parsedReq.success ? voiceoverScript(parsedReq.data) : undefined);
  const primary = (a.brand as { colours?: { primary?: string } } | null)?.colours?.primary ?? "#1f2a2e";
  return (
    <ContributorAssignment
      token={token}
      associationName={a.association.name}
      illustrative={a.association.illustrative || a.story.illustrative}
      brandColour={primary}
      title={a.story.title}
      summary={brief.summary}
      safety={brief.safetyAndPermissions}
      cards={cards}
      initialMedia={a.media}
      initialLinks={a.links}
      submittedAt={a.link.submittedAt}
      haveFootage={a.haveFootage}
      lastJobStatus={a.lastJob?.status ?? null}
      maxUploadBytes={env.maxUploadBytes}
      {...(req.voiceover && script ? { voiceover: script } : {})}
      {...(req.music ? { music: { musicLink: a.story.music_url ?? null } } : {})}
    />
  );
}
