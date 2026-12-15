import { redirect } from "next/navigation";
import { userClient } from "@/lib/supabase/server";
import { CONCEPT_LINE, ConceptTag } from "@/components/concept";
import { env } from "@/lib/env";

async function signIn(form: FormData) {
  "use server";
  const sb = await userClient();
  const { error } = await sb.auth.signInWithPassword({ email: String(form.get("email")), password: String(form.get("password")) });
  if (error) redirect("/sign-in?error=1");
  redirect("/start");
}

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  // Open demo: the proxy has already signed the visitor in, so there is nothing to do here.
  if (env.openDemo) {
    const { data } = await (await userClient()).auth.getUser();
    if (data.user) redirect("/start");
  }
  return (
    <main className="mx-auto grid max-w-4xl gap-12 px-6 py-16 md:grid-cols-[1fr_360px] md:py-24">
      <section>
        <div className="flex items-center gap-3 bg-night-900 px-3 py-2 text-white"><span className="font-bold">Story Studio</span><ConceptTag /></div>
        <h1 className="mt-1 text-3xl font-bold tracking-tight leading-tight md:text-4xl">Turn a member&apos;s story into a film the association can post</h1>
        <ol className="mt-6 space-y-3 text-ink-soft">
          <li><span className="font-medium text-ink">1. Brief.</span> Pick an organisation and its products. Story Studio already knows the public facts, so you confirm a few answers and get the brief and shot list.</li>
          <li><span className="font-medium text-ink">2. Filming.</span> Send one link. People on site film on their phone, guided shot by shot, or a crew delivers.</li>
          <li><span className="font-medium text-ink">3. First cut.</span> A branded, captioned film is made automatically from what they upload.</li>
          <li><span className="font-medium text-ink">4. Sign-off.</span> The editor and the association approve, then you download a ready-to-post package.</li>
        </ol>
        <p className="mt-6 text-sm"><a href="/sample" className="underline">See a sample story, no account needed</a></p>
      </section>
      <section>
      <h2 className="text-2xl font-bold tracking-tight">Sign in</h2>
      {env.openDemo && <p className="mt-2 text-sm text-alert" data-testid="open-demo-unavailable">The open demo account isn&apos;t available right now.</p>}
      <form action={signIn} className="mt-6 space-y-4">
        <label className="block text-sm">
          Email
          <input name="email" type="email" required autoComplete="email" className="mt-1 w-full rounded border border-line bg-card px-3 py-2" />
        </label>
        <label className="block text-sm">
          Password
          <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded border border-line bg-card px-3 py-2" />
        </label>
        {error && <p className="text-sm text-alert">That email and password did not match.</p>}
        <button className="w-full rounded-full bg-green-500 py-2.5 font-semibold text-ink hover:bg-green-600">Sign in</button>
      </form>
      <p className="mt-6 text-xs text-ink-soft">{CONCEPT_LINE}</p>
      </section>
    </main>
  );
}
