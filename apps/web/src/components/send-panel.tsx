"use client";
import { useState } from "react";

/**
 * Shown once, right after a contributor link is made: the link is never stored, so this is the
 * only moment it can be sent. Everything here runs in the editor's browser; nothing is sent for them.
 */
export function SendPanel(p: { url: string; message: string; qrSvg: string; printHref: string; label: string }) {
  const [copied, setCopied] = useState<"" | "message" | "link">("");
  const copy = async (what: "message" | "link") => {
    await navigator.clipboard.writeText(what === "message" ? p.message : p.url);
    setCopied(what);
  };
  const wa = `https://wa.me/?text=${encodeURIComponent(p.message)}`;
  const mail = `mailto:?subject=${encodeURIComponent("Filming for our story")}&body=${encodeURIComponent(p.message)}`;
  return (
    <div className="mt-3 space-y-3 rounded bg-ok-soft p-3 text-sm" data-testid="send-panel">
      <p className="font-medium">Send this to {p.label || "the person filming"} now. The link is shown only once.</p>
      <label className="block text-xs text-ink-soft">Message
        <textarea readOnly rows={5} value={p.message} className="mt-1 w-full rounded border border-line bg-card px-2 py-1 text-sm text-ink" />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => copy("message")} className="rounded-full bg-night-900 px-3 py-1.5 text-white">{copied === "message" ? "Copied ✓" : "Copy message"}</button>
        <a href={wa} target="_blank" rel="noreferrer noopener" className="rounded-full border border-ink px-3 py-1.5">WhatsApp</a>
        <a href={mail} className="rounded-full border border-ink px-3 py-1.5">Email</a>
        <button type="button" onClick={() => copy("link")} className="rounded-full border border-ink px-3 py-1.5">{copied === "link" ? "Link copied ✓" : "Copy link only"}</button>
        <a href={p.printHref} target="_blank" rel="noreferrer" className="rounded-full border border-ink px-3 py-1.5">Printable brief</a>
      </div>
      <figure className="flex items-center gap-3">
        <div className="w-28 shrink-0 rounded bg-white p-1" dangerouslySetInnerHTML={{ __html: p.qrSvg }} />
        <figcaption className="text-xs text-ink-soft">Scan with a phone camera to open the assignment. Handy when you're on site together.</figcaption>
      </figure>
    </div>
  );
}
