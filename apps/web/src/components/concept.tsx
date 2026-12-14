/** The disclaimer, designed in: a CONCEPT tag in every top bar and a footer line on every page. */
export const CONCEPT_LINE = "An independent concept by Elliott Franks. Not commissioned, reviewed or endorsed by the Renewable Energy Council Asia-Pacific.";

export function ConceptTag() {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none border border-mint-400 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-mint-400 [&::-webkit-details-marker]:hidden">Concept</summary>
      <p className="absolute left-0 top-7 z-20 w-72 bg-card p-3 text-xs text-ink shadow-[0_8px_24px_rgba(17,13,61,0.18)]">{CONCEPT_LINE}</p>
    </details>
  );
}

export function ConceptFooter({ extra }: { extra?: string }) {
  return (
    <footer className="mt-12 bg-night-900 py-8 text-xs leading-relaxed text-night-300 print:hidden">
      <div className="mx-auto max-w-6xl space-y-3 px-4 sm:px-6">
        <p className="text-white/90">Story Studio is an independent design concept. RECAP&apos;s name and colours are used for illustration only. It does not use RECAP&apos;s logo and does not speak for RECAP.{extra ? ` ${extra}` : ""}</p>
        <p>We acknowledge the Traditional Custodians of the lands where this work is made and where its stories are filmed, and pay our respects to Elders past and present.</p>
      </div>
    </footer>
  );
}
