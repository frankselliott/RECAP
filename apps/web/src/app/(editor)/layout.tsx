import Link from "next/link";
import { ConceptFooter, ConceptTag } from "@/components/concept";
import { NavLink } from "@/components/nav-link";
import { redirect } from "next/navigation";
import { processingStatus } from "@/lib/processing";
import { requireUser, userClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";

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
    <div className="flex min-h-dvh flex-col">
      <header className="bg-night-900 text-white print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 text-sm sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/start" className="text-lg font-bold tracking-tight">Story Studio</Link>
            <ConceptTag />
          </div>
          <div className="ml-auto flex min-w-0 items-center gap-3 sm:order-last">
            {env.openDemo ? (
              <>
                <Link href="/sample" className="text-white/80 underline-offset-4 hover:text-white hover:underline">Sample story</Link>
                <span className="text-night-300" data-testid="open-demo-badge" title="No sign-in. Everyone shares one demo account.">Open demo</span>
              </>
            ) : (
              <>
                <span className="hidden max-w-[14rem] truncate text-night-300 sm:inline" title={user.email ?? undefined}>{user.email}</span>
                <form action={signOut}>
                  <button className="rounded-full border border-white/40 px-3 py-1 text-white/80 hover:text-white" title={`Signed in as ${user.email}`}>Sign out</button>
                </form>
              </>
            )}
          </div>
          <nav className="flex w-full gap-4 overflow-x-auto text-white/80 sm:w-auto">
            <NavLink href="/overview" className="hover:text-white">Overview</NavLink>
            <NavLink href="/week" className="hover:text-white">This week</NavLink>
            <NavLink href="/stories/new" className="hover:text-white">New story</NavLink>
            <NavLink href="/settings/associations" className="hover:text-white">Organisations</NavLink>
          </nav>
          {proc && (
            <span
              data-testid="processing-status"
              title={proc.online ? "Uploads are being checked and first cuts made." : `No processing for ${proc.lastSeen ? "a while" : "this project yet"}. Uploads wait until it's back.${proc.queued ? ` ${proc.queued} waiting.` : ""}`}
              className={`flex items-center gap-1.5 text-xs ${proc.online ? "text-mint-400" : "text-ochre"}`}
            >
              <span aria-hidden="true" className={`inline-block h-2 w-2 rounded-full ${proc.online ? "bg-mint-400" : "bg-ochre"}`} />
              {proc.online ? "Ready to make films" : "Film-making paused"}
            </span>
          )}
        </div>
      </header>
      <div className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</div>
      <ConceptFooter />
    </div>
  );
}
