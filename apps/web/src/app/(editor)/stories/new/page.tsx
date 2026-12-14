import { randomUUID } from "node:crypto";
import { ORGANISATIONS } from "@studio/core";
import { createFromFlow } from "./actions";
import { NewStoryFlow } from "./wizard";

export const dynamic = "force-dynamic";

export default async function NewStory({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main id="main">
      <NewStoryFlow orgs={ORGANISATIONS} action={createFromFlow} idempotencyKey={randomUUID()} error={error} />
    </main>
  );
}
