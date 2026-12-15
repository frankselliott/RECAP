import { ConceptFooter } from "@/components/concept";
import { PublicHeader } from "@/components/public-chrome";

/** Public pages: no sign-in, static where possible, and the same concept disclaimer as everywhere else. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-card">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-card focus:p-2">Skip to content</a>
      <PublicHeader />
      <main id="main" className="flex-1 bg-card">{children}</main>
      <ConceptFooter extra="The sample story uses a fictional person, a synthetic voice, and drawings over openly licensed stills in place of footage. SPD Energy and Stride have not reviewed it." />
    </div>
  );
}
