import { randomUUID } from "node:crypto";
import { ORGANISATIONS, OUTPUTS, OUTPUT_LABELS, STORY_IDEAS } from "@studio/core";
import { createFromFlow } from "./actions";
import { NewStoryFlow } from "./wizard";

export const dynamic = "force-dynamic";

export default async function NewStory({ searchParams }: { searchParams: Promise<{ error?: string; as?: string }> }) {
  const { error, as } = await searchParams;
  const startAs = as === "recap" || as === "member" ? as : undefined;
  return (
    <main id="main">
      <NewStoryFlow orgs={ORGANISATIONS} ideas={[...STORY_IDEAS]} outputs={OUTPUTS.map((id) => ({ id, ...OUTPUT_LABELS[id] }))} action={createFromFlow} idempotencyKey={randomUUID()} error={error} startAs={startAs} />
    </main>
  );
}
