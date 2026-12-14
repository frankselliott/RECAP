import { redirect } from "next/navigation";
import { userClient } from "@/lib/supabase/server";

async function signIn(form: FormData) {
  "use server";
  const sb = await userClient();
  const { error } = await sb.auth.signInWithPassword({ email: String(form.get("email")), password: String(form.get("password")) });
  if (error) redirect("/sign-in?error=1");
  redirect("/");
}

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="mx-auto grid max-w-4xl gap-12 px-6 py-16 md:grid-cols-[1fr_360px] md:py-24">
      <section>
        <p className="text-sm text-ink-soft">Story Studio</p>
        <h1 className="mt-1 font-serif text-3xl leading-tight md:text-4xl">Turn a member&apos;s story into a film the association can post</h1>
        <ol className="mt-6 space-y-3 text-ink-soft">
          <li><span className="font-medium text-ink">1. Brief.</span> Describe what&apos;s happening; you get a filming brief with the questions and shots.</li>
          <li><span className="font-medium text-ink">2. Filming.</span> Send one link. People on site film on their phone, guided shot by shot.</li>
          <li><span className="font-medium text-ink">3. First cut.</span> A branded, captioned film is made automatically from what they upload.</li>
          <li><span className="font-medium text-ink">4. Sign-off.</span> The editor and the association approve, then you download a ready-to-post package.</li>
        </ol>
        <p className="mt-6 text-sm"><a href="/demo" className="underline">See a finished example, no account needed</a></p>
      </section>
      <section>
      <h2 className="font-serif text-2xl">Sign in</h2>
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
        <button className="w-full rounded bg-ink py-2.5 font-medium text-white">Sign in</button>
      </form>
      <p className="mt-10 text-xs text-ink-soft">An independent concept by Elliott Franks. Not an official RECAP product.</p>
      </section>
    </main>
  );
}
