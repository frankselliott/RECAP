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
    <main className="mx-auto max-w-sm px-6 py-20">
      <p className="text-sm text-ink-soft">Story Studio</p>
      <h1 className="mt-1 font-serif text-3xl">Sign in</h1>
      <form action={signIn} className="mt-8 space-y-4">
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
    </main>
  );
}
