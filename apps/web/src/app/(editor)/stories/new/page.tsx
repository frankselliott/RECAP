import { randomUUID } from "node:crypto";
import { ORGANISATIONS, OUTPUTS, OUTPUT_LABELS, STORY_IDEAS } from "@studio/core";
import { createFromFlow } from "./actions";
import { NewStoryFlow } from "./wizard";

export const dynamic = "force-dynamic";

export default async function NewStory({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main id="main">
      <NewStoryFlow orgs={ORGANISATIONS} ideas={[...STORY_IDEAS]} outputs={OUTPUTS.map((id) => ({ id, ...OUTPUT_LABELS[id] }))} action={createFromFlow} idempotencyKey={randomUUID()} error={error} />
    </main>
  );
}
