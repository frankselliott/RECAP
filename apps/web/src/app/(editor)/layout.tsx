import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";

export default async function EditorLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-6 py-3 text-sm">
          <Link href="/" className="font-serif text-lg">
            Story Studio
          </Link>
          <nav className="flex gap-4 text-ink-soft">
            <Link href="/">Stories</Link>
            <Link href="/stories/new">New story</Link>
            <Link href="/settings/canva">Canva</Link>
          </nav>
          <span className="ml-auto text-ink-soft">{user.email}</span>
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-6 py-8">{children}</div>
      <footer className="mx-auto max-w-6xl px-6 pb-8 text-xs text-ink-soft">An independent concept by Elliott Franks. Not an official RECAP product. Demonstration associations are fictional.</footer>
    </div>
  );
}
