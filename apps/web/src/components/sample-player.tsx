"use client";
import { useEffect, useRef, useState } from "react";

/**
 * The sample film with its running order beside it. Every quote, every received file and every
 * review note on the page can jump the film to its moment (SeekTo), so a visitor sees exactly
 * where a phone clip or an interview answer ended up.
 */
export function SamplePlayer(p: {
  landscape: string;
  vertical: string | null;
  poster: string;
  title: string;
  endsAt: number | null;
  chapters: Array<{ at: number; label: string; text: string }>;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [shape, setShape] = useState<"landscape" | "vertical">("landscape");
  const [now, setNow] = useState(0);
  useEffect(() => {
    const onSeek = (e: Event) => {
      const at = (e as CustomEvent<number>).detail;
      const v = video.current;
      if (!v) return;
      v.currentTime = p.endsAt != null ? Math.min(at, p.endsAt - 0.5) : at;
      void v.play().catch(() => undefined);
      v.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    window.addEventListener("sample-seek", onSeek);
    return () => window.removeEventListener("sample-seek", onSeek);
  }, [p.endsAt]);
  const current = [...p.chapters].reverse().find((c) => now >= c.at - 0.2);
  const src = shape === "vertical" && p.vertical ? p.vertical : p.landscape;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <div>
        <div className={shape === "vertical" ? "mx-auto max-w-[min(100%,22rem)]" : ""}>
          <video
            key={src}
            ref={video}
            src={src}
            poster={shape === "landscape" ? p.poster : undefined}
            controls
            playsInline
            preload="metadata"
            onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
            className={`w-full bg-night-950 ${shape === "vertical" ? "aspect-[9/16]" : "aspect-video"}`}
            aria-label={`${p.title}, ${shape} version`}
            data-testid="sample-video"
          />
        </div>
        {p.vertical && (
          <div className="mt-2 flex gap-2 text-sm" role="group" aria-label="Film shape">
            {(["landscape", "vertical"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={shape === s} onClick={() => setShape(s)} className={`min-h-9 rounded-full px-3 ${shape === s ? "bg-night-900 text-white" : "border border-line bg-card"}`}>
                {s === "landscape" ? "Landscape 16:9" : "Vertical 9:16 for social"}
              </button>
            ))}
          </div>
        )}
      </div>
      <ol className="divide-y divide-line border-y border-line self-start" aria-label="Running order: what he says, in film order">
        {p.chapters.map((c) => {
          const playing = current === c;
          const beyond = p.endsAt != null && c.at >= p.endsAt;
          return (
            <li key={c.at}>
              <button
                type="button"
                disabled={beyond}
                onClick={() => window.dispatchEvent(new CustomEvent("sample-seek", { detail: c.at }))}
                className={`grid w-full grid-cols-[3.25rem_1fr] gap-2 px-1 py-2.5 text-left hover:bg-card disabled:cursor-not-allowed disabled:opacity-60 ${playing ? "bg-card" : ""}`}
                aria-current={playing ? "true" : undefined}
              >
                <span className="font-mono text-sm text-ink-soft tabular">{Math.floor(c.at / 60)}:{String(Math.floor(c.at % 60)).padStart(2, "0")}</span>
                <span>
                  <span className={`block text-xs font-semibold uppercase tracking-[0.08em] ${playing ? "text-green-700" : "text-ink-soft"}`}>{c.label}{beyond ? " · not in this copy" : ""}</span>
                  <span className="mt-0.5 block text-sm leading-snug">&ldquo;{c.text}&rdquo;</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A timecode anywhere on the page that plays the sample film from that moment. */
export function SeekTo({ at, children, className }: { at: number; children: React.ReactNode; className?: string }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("sample-seek", { detail: at }))} className={className ?? "font-mono text-sm underline"}>
      {children}
    </button>
  );
}
