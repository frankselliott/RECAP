/** A story page: stage bar, headline and the film area appear at once while the story loads. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse" data-testid="page-loading">
      <span className="sr-only">Opening the story…</span>
      <div className="h-3 w-40 rounded bg-line" />
      <div className="mt-3 h-9 w-3/4 max-w-2xl rounded bg-line" />
      <div className="mt-4 flex gap-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-6 w-20 rounded bg-line" />)}</div>
      <div className="mt-8 grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="aspect-video rounded bg-line/70" />
        <div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-12 rounded bg-line/70" />)}</div>
      </div>
    </div>
  );
}
