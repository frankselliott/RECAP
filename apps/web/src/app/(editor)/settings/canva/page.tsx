import { env } from "@/lib/env";
import { redirect } from "next/navigation";
import { canvaStatus } from "@studio/core";
import { checkRegistry, loadCanvaRegistry } from "@studio/engine";
import { canvaRedirectUri, canvaServerEnv } from "@/lib/canva";
import { actorFor } from "@/lib/review";
import { adminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const box = "border-t-2 border-ink pt-4";

async function disconnect() {
  "use server";
  if (env.openDemo) redirect("/start");
  const { user } = await requireUser();
  if (!(await actorFor(user)).recapEditor) redirect("/settings/canva?error=Only%20a%20RECAP%20editor%20can%20disconnect%20Canva.");
  await adminClient().from("canva_connections").delete().eq("id", "default");
  redirect("/settings/canva?disconnected=1");
}

const EDITOR_HEADLINE = { "not-configured": "Canva isn't connected yet.", "not-connected": "Canva isn't connected yet.", connected: "Canva is connected.", error: "Canva needs attention." } as const;
const EDITOR_DETAIL = {
  "not-configured": "Social cards are made without Canva for now, and films are unaffected. An administrator needs to finish the setup.",
  "not-connected": "Social cards are made without Canva for now, and films are unaffected. A RECAP editor can connect the Canva account below.",
  connected: "Social cards for each story are made from the association's Canva designs. Films are made by Story Studio and labelled that way.",
  error: "Until it's fixed, social cards are made without Canva. Films are unaffected. Try reconnecting below.",
} as const;
const STATE_LABEL = { "not-configured": "Not set up", "not-connected": "Not connected", connected: "Connected", error: "Needs attention" } as const;

export default async function CanvaSettings({ searchParams }: { searchParams: Promise<{ error?: string; connected?: string; disconnected?: string }> }) {
  const { user } = await requireUser();
  if (!(await actorFor(user)).recapEditor || env.openDemo) redirect("/start");
  const q = await searchParams;
  const status = await canvaStatus(adminClient(), canvaServerEnv());
  const registry = await loadCanvaRegistry();
  const registryProblems = checkRegistry(registry);
  return (
    <main className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Canva</h1>
        <p className="text-sm text-ink-soft">Story Studio uses Canva behind the scenes for social cards. Contributors never see it. If Canva is unavailable, films and thumbnails are still made by Story Studio itself.</p>
        {q.error && <p role="alert" data-testid="page-error" className="mt-3 rounded bg-alert-soft p-3 text-sm text-alert">{q.error}</p>}
        {q.connected && <p className="mt-3 rounded bg-ok-soft p-3 text-sm">Canva connected.</p>}
      </div>
      <section className={box} aria-labelledby="conn">
        <h2 id="conn" className="font-medium">What this means for your stories</h2>
        <p className="mt-2 text-sm" data-testid="canva-status">
          <span className={`font-medium ${status.state === "connected" ? "text-ok" : status.state === "error" ? "text-alert" : ""}`}>{EDITOR_HEADLINE[status.state]}</span> {EDITOR_DETAIL[status.state]}
          {status.connectedAt && status.state === "connected" && <span className="text-ink-soft"> Connected {new Date(status.connectedAt).toLocaleString("en-AU")}.</span>}
        </p>
        {status.state !== "not-configured" && (
          <div className="mt-3 flex gap-2">
            <a href="/api/canva/connect" className="rounded-full bg-night-900 px-3 py-1.5 text-sm text-white">{status.state === "connected" ? "Reconnect" : "Connect Canva"}</a>
            {status.state !== "not-connected" && (
              <form action={disconnect}>
                <button className="rounded-full border border-ink px-3 py-1.5 text-sm">Disconnect</button>
              </form>
            )}
          </div>
        )}
      </section>
      <details className={box}>
        <summary className="cursor-pointer font-medium">For administrators</summary>
        <p className="mt-3 text-sm">Status: {STATE_LABEL[status.state]}. {status.detail}</p>
        {status.state === "not-configured" && (
          <p className="mt-2 text-sm text-ink-soft">Set CANVA_CLIENT_ID, CANVA_CLIENT_SECRET and CANVA_TOKEN_KEY on the web app and the worker, and register this redirect URL in the Canva integration: <code className="font-mono text-xs">{canvaRedirectUri()}</code></p>
        )}
        <h3 className="mt-4 text-sm font-medium">Component registry {registry.version}</h3>
        <p className="text-sm text-ink-soft">Account: {registry.account}. Masters are protected: Story Studio only creates new designs from them and never edits, overwrites or republishes them.</p>
        {registryProblems.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm text-alert">{registryProblems.map((p) => <li key={p}>{p}</li>)}</ul>}
        <table className="mt-3 w-full text-left text-sm">
          <thead className="text-ink-soft"><tr><th className="py-1">Component</th><th>Use</th><th>Master</th></tr></thead>
          <tbody>
            {registry.components.map((c) => (
              <tr key={c.key} className="border-t border-line align-top">
                <td className="py-1">{c.label} <span className="text-xs text-ink-soft">v{c.version}</span></td>
                <td>{c.status === "active" ? "Generated for each story" : c.status === "qa-only" ? "Testing only" : "Reference for editors"}</td>
                <td className="font-mono text-xs">{c.master.designId ?? c.master.brandTemplateId}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className="mt-4 text-sm font-medium">Association variants</h3>
        <ul className="mt-1 space-y-1 text-sm">
          {Object.entries(registry.associations).map(([slug, a]) => (
            <li key={slug}>
              {a.name}{a.fictional ? " (fictional)" : ""}: {Object.entries(a.variants).map(([k, v]) => <span key={k} className="font-mono text-xs">{k} → {v.designId}</span>)}
            </li>
          ))}
        </ul>
      </details>
    </main>
  );
}
