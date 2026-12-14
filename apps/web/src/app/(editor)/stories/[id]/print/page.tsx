import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { SHOT_LIBRARY, type Brief, type ShotTypeId } from "@studio/core";
import { env } from "@/lib/env";
import { requireUser } from "@/lib/supabase/server";
import { hashToken, looksLikeToken } from "@/lib/tokens";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Printable brief" };

/** A one-page brief for film crews: print it or save it as a PDF from the browser. */
export default async function PrintBrief({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ link?: string }> }) {
  const { id } = await params;
  const { link } = await searchParams;
  const { sb } = await requireUser();
  const { data: story } = await sb.from("stories").select("title, due_date, illustrative, associations(name)").eq("id", id).maybeSingle();
  if (!story) notFound();
  const { data: row } = await sb.from("briefs").select("content, approved_at, version").eq("story_id", id).order("version", { ascending: false }).limit(1).single();
  const b = row!.content as Brief;
  // The upload link is printed only if it is this story's own, live link.
  let upload: { url: string; qr: string } | null = null;
  if (link && looksLikeToken(link)) {
    const { data: l } = await sb.from("contributor_links").select("id, revoked_at, expires_at").eq("story_id", id).eq("token_hash", hashToken(link)).maybeSingle();
    if (l && !l.revoked_at && new Date(l.expires_at) > new Date()) {
      const url = `${env.appUrl}/c/${link}`;
      upload = { url, qr: await QRCode.toString(url, { type: "svg", margin: 1 }) };
    }
  }
  const assoc = (story.associations as unknown as { name: string }).name;
  const order = { essential: 0, helpful: 1, optional: 2 } as const;
  const shots = [...b.shots].sort((x, y) => order[x.status] - order[y.status]);
  return (
    <main className="mx-auto max-w-3xl bg-white p-6 text-[13px] leading-snug text-black print:p-0">
      <div className="mb-4 flex items-center justify-between print:hidden">
        <p className="text-sm text-ink-soft">{row!.approved_at ? "Approved brief" : "Draft brief: not approved yet"}</p>
        <PrintButton />
      </div>
      <header className="border-b-2 border-black pb-2">
        <p className="text-xs uppercase tracking-wide">{assoc} · Production brief{story.due_date ? ` · needed by ${story.due_date}` : ""}{story.illustrative ? " · illustrative, not reviewed by the organisation" : ""}</p>
        <h1 className="font-serif text-2xl">{story.title}</h1>
      </header>
      <section className="mt-3 grid grid-cols-[1fr_auto] gap-4">
        <div>
          <p>{b.summary}</p>
          <p className="mt-2"><strong>Central question:</strong> {b.centralQuestion}</p>
          <p className="mt-1"><strong>Angle:</strong> {b.angle}</p>
        </div>
        {upload && (
          <figure className="w-28 text-center text-[10px]">
            <div dangerouslySetInnerHTML={{ __html: upload.qr }} />
            <figcaption>Scan to upload footage</figcaption>
          </figure>
        )}
      </section>
      <h2 className="mt-4 border-b border-black font-serif text-lg">Interview</h2>
      <ol className="mt-1 list-decimal space-y-1 pl-5">
        {b.interviewQuestions.map((q) => (
          <li key={q.id}>{q.question}{q.followUps.length ? <span className="text-neutral-600"> Follow-up: {q.followUps.join(" ")}</span> : null}</li>
        ))}
      </ol>
      <p className="mt-1 text-neutral-600">Let the speaker answer in full sentences that make sense on their own. Don&apos;t suggest answers.</p>
      <h2 className="mt-4 border-b border-black font-serif text-lg">Shot list</h2>
      <table className="mt-1 w-full border-collapse">
        <thead><tr className="text-left"><th className="w-24 py-1"></th><th>Shot</th><th className="w-20">Length</th><th className="w-20">Priority</th></tr></thead>
        <tbody>
          {shots.map((s) => {
            const lib = SHOT_LIBRARY[s.shotType as ShotTypeId];
            return (
              <tr key={s.id} className="break-inside-avoid border-t border-neutral-300 align-top">
                <td className="py-1 pr-2"><div className="w-20" dangerouslySetInnerHTML={{ __html: lib.diagram }} /></td>
                <td className="py-1 pr-2"><strong>{lib.title}.</strong> {s.whatToFilm} <span className="text-neutral-600">{lib.tips[0]}</span></td>
                <td className="py-1">{lib.durationSec.ideal >= 60 ? `${Math.round(lib.durationSec.ideal / 60)} min` : `${lib.durationSec.ideal} s`}</td>
                <td className="py-1 capitalize">{s.status}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <h2 className="mt-4 border-b border-black font-serif text-lg">Delivery</h2>
      <ul className="mt-1 list-disc pl-5">
        <li>Landscape (16:9), 1080p or better, 25 or 30 fps. Keep phones horizontal. A few vertical (9:16) shots are welcome.</li>
        <li>Clean interview sound: a clip-on microphone if you have one, no music, away from traffic or machinery.</li>
        <li>Upload the original files, unedited. Name them however you like; the team matches clips to shots.</li>
        {upload ? <li>Upload link: <span className="break-all font-mono text-[11px]">{upload.url}</span></li> : <li>Ask the editor for the upload link.</li>}
      </ul>
      <h2 className="mt-4 border-b border-black font-serif text-lg">Safety and permission</h2>
      <ul className="mt-1 list-disc pl-5">{b.safetyAndPermissions.map((x) => <li key={x}>{x}</li>)}</ul>
    </main>
  );
}
