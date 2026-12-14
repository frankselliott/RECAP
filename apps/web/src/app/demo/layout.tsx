import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: { default: "Demo", template: "%s · Story Studio demo" } };

/** Public demo: no account, static files only. Every page is labelled illustrative. */
export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-card">
        <p className="bg-ochre-soft px-4 py-2 text-center text-sm [@media(max-height:700px)]:py-1 [@media(max-height:700px)]:text-xs">
          <strong>Illustrative demonstration.</strong><span className="[@media(max-height:700px)]:hidden"> Fictional association, computer voice and test footage. Not a real story and not an official RECAP product.</span><span className="hidden [@media(max-height:700px)]:inline"> Fictional; not an official RECAP product.</span>
        </p>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 text-sm [@media(max-height:700px)]:py-1.5">
          <Link href="/demo" className="font-serif text-lg">
            Story Studio <span className="text-ink-soft">demo</span>
          </Link>
          <nav aria-label="Demo" className="flex gap-4 text-ink-soft">
            <Link href="/demo/story">Watch a completed story</Link>
            <Link href="/demo/workflow">Experience the workflow</Link>
          </nav>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-5xl px-5 py-8">{children}</main>
      <footer className="mx-auto max-w-5xl px-5 pb-10 text-xs text-ink-soft">
        An independent concept by Elliott Franks. Not an official RECAP product and not endorsed by RECAP. Demonstration associations and organisations are fictional.
      </footer>
    </div>
  );
}
