import Link from "next/link";
import { redirect } from "next/navigation";
import { processingStatus } from "@/lib/processing";
import { requireUser, userClient } from "@/lib/supabase/server";

async function signOut() {
  "use server";
  const sb = await userClient();
  await sb.auth.signOut({ scope: "local" }); // this device only
  redirect("/sign-in");
}

export default async function EditorLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  const proc = await processingStatus().catch(() => null);
  return (
    <div className="min-h-dvh">
      <header className="border-b border-line bg-card print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm sm:px-6">
          <Link href="/" className="font-serif text-lg">
            Story Studio
          </Link>
          <div className="ml-auto flex min-w-0 items-center gap-3 sm:order-last">
            <span className="hidden max-w-[14rem] truncate text-ink-soft sm:inline" title={user.email ?? undefined}>{user.email}</span>
            <form action={signOut}>
              <button className="rounded border border-line px-2 py-1 text-ink-soft hover:text-ink" title={`Signed in as ${user.email}`}>Sign out</button>
            </form>
          </div>
          <nav className="flex w-full gap-4 overflow-x-auto text-ink-soft sm:w-auto">
            <Link href="/">Stories</Link>
            <Link href="/stories/new">New story</Link>
            <Link href="/settings/associations">Associations</Link>
          </nav>
          {proc && (
            <span
              data-testid="processing-status"
              title={proc.online ? "Uploads are being checked and first cuts made." : `No processing for ${proc.lastSeen ? "a while" : "this project yet"}. Uploads wait until it's back.${proc.queued ? ` ${proc.queued} waiting.` : ""}`}
              className={`flex items-center gap-1.5 text-xs ${proc.online ? "text-ok" : "text-alert"}`}
            >
              <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${proc.online ? "bg-ok" : "bg-alert"}`} />
              Processing {proc.online ? "online" : "offline"}
            </span>
          )}
        </div>
      </header>
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</div>
      <footer className="mx-auto max-w-6xl px-6 pb-8 text-xs text-ink-soft print:hidden">An independent concept by Elliott Franks. Not an official RECAP product. Demonstration associations are fictional.</footer>
    </div>
  );
}
