import Link from "next/link";
import { ConceptTag } from "@/components/concept";

/**
 * The public side of Story Studio (front door, sample story, how it works): an editorial page,
 * not the workspace. One next action is always in the top bar.
 */
export function PublicHeader() {
  return (
    <header className="bg-night-900 text-white print:hidden">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm sm:px-6">
        <div className="flex items-center gap-3">
          <Link href="/" className="text-lg font-bold tracking-tight">Story Studio</Link>
          <ConceptTag />
        </div>
        <nav aria-label="Main" className="order-last flex w-full gap-5 text-white/85 sm:order-none sm:w-auto">
          <Link href="/sample" className="hover:text-white">Sample story</Link>
          <Link href="/how-it-works" className="hover:text-white">How it works</Link>
          <Link href="/sample/filming" className="hover:text-white">The filming guide</Link>
        </nav>
        <Link href="/start" className="ml-auto rounded-full border border-white/50 px-3 py-1 text-white hover:border-white" data-testid="open-studio">Open the studio</Link>
      </div>
    </header>
  );
}

export const kicker = "text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft";
export const btnPrimary = "inline-flex min-h-11 items-center rounded-full bg-green-500 px-5 py-2 font-semibold text-ink hover:bg-green-600";
export const btnSecondary = "inline-flex min-h-11 items-center rounded-full border border-ink px-5 py-2 font-semibold hover:bg-card";
