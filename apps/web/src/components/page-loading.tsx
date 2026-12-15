/** Shown the moment a studio page is clicked, while the server gathers the story data. */
export function PageLoading() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse" data-testid="page-loading">
      <span className="sr-only">Loading…</span>
      <div className="h-3 w-32 rounded bg-line" />
      <div className="mt-3 h-8 w-2/3 max-w-xl rounded bg-line" />
      <div className="mt-3 h-4 w-1/2 max-w-md rounded bg-line" />
      <div className="mt-8 space-y-3">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-14 rounded bg-line/70" />)}
      </div>
    </div>
  );
}
