import type { Metadata } from "next";
import Link from "next/link";
import { ConceptFooter, ConceptTag } from "@/components/concept";

export const metadata: Metadata = { title: { default: "Demo", template: "%s · Story Studio demo" } };

/** Public demo: no account, static files only. Every page is labelled illustrative. */
export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-night-900 text-white">
        <p className="bg-ochre-soft px-4 py-2 text-center text-sm text-ink [@media(max-height:700px)]:py-1 [@media(max-height:700px)]:text-xs">
          <strong>Illustrative demonstration.</strong><span className="[@media(max-height:700px)]:hidden"> Fictional association, computer voice and test footage. Not a real story.</span><span className="hidden [@media(max-height:700px)]:inline"> Fictional; not a real story.</span>
        </p>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 text-sm [@media(max-height:700px)]:py-1.5">
          <div className="flex items-center gap-3">
            <Link href="/demo" className="text-lg font-bold tracking-tight">Story Studio <span className="font-normal text-night-300">demo</span></Link>
            <ConceptTag />
          </div>
          <nav aria-label="Demo" className="flex gap-4 text-white/80">
            <Link href="/demo/story" className="hover:text-white">Watch a completed story</Link>
            <Link href="/demo/workflow" className="hover:text-white">Experience the workflow</Link>
          </nav>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-5 py-8">{children}</main>
      <ConceptFooter extra="Demonstration associations and organisations are fictional." />
    </div>
  );
}
