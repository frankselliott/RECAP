"use client";
import { useEffect, useRef } from "react";

/**
 * Film player plus a timecoded note form. "Use current time" copies the playhead
 * into the note so feedback points at an exact moment.
 */
export interface Marker { at: number; kind: "cut" | "note"; label: string }

export function ReviewPlayer({ films, poster, action, replaceAction, hidden, durationSec = 0, markers = [] }: { films: Array<{ label: string; url: string }>; poster?: string; action: (f: FormData) => void | Promise<void>; /** Editors only: make a version with other footage at the paused moment. */ replaceAction?: (f: FormData) => void | Promise<void>; hidden: Record<string, string>; durationSec?: number; markers?: Marker[] }) {
  const video = useRef<HTMLVideoElement>(null);
  const at = useRef<HTMLInputElement>(null);
  const seek = (s: number) => {
    if (video.current) {
      video.current.currentTime = s;
      void video.current.play();
    }
  };
  const stamp = () => {
    if (at.current && video.current) at.current.value = `${Math.floor(video.current.currentTime / 60)}:${String(Math.floor(video.current.currentTime % 60)).padStart(2, "0")}`;
  };
  useEffect(() => {
    (window as unknown as { __reviewSeek?: (s: number) => void }).__reviewSeek = seek;
  });
  return (
    <div>
      {films[0] && (
        <video ref={video} src={films[0].url} poster={poster} controls playsInline preload="metadata" className="aspect-video w-full bg-black" data-testid="review-video" />
      )}
      {durationSec > 0 && markers.length > 0 && (
        // Where the excerpts join (indigo) and where notes were left (orange); each jumps the film there.
        <div className="relative h-6 bg-night-900" data-testid="film-markers" aria-label="Moments in the film">
          {markers.map((m, i) => (
            <button
              key={i}
              type="button"
              onClick={() => seek(m.at)}
              title={`${m.kind === "note" ? "Note" : "Excerpt"} at ${Math.floor(m.at / 60)}:${String(Math.floor(m.at % 60)).padStart(2, "0")}: ${m.label}`}
              aria-label={`${m.kind === "note" ? "Note" : m.label} at ${Math.floor(m.at / 60)}:${String(Math.floor(m.at % 60)).padStart(2, "0")}`}
              className={`absolute top-1 h-4 w-1.5 -translate-x-1/2 ${m.kind === "note" ? "bg-ochre" : "bg-night-300"}`}
              style={{ left: `${Math.min(100, (m.at / durationSec) * 100)}%` }}
            />
          ))}
        </div>
      )}
      {films.length > 1 && (
        <p className="mt-2 px-3 text-sm text-white">
          Other versions: {films.slice(1).map((f) => <a key={f.label} href={f.url} className="mr-3 font-mono underline" target="_blank" rel="noreferrer">{f.label}</a>)}
        </p>
      )}
      <form action={action} className={`grid gap-2 bg-card p-3 ${replaceAction ? "sm:grid-cols-[150px_1fr_auto_auto]" : "sm:grid-cols-[150px_1fr_auto]"}`}>
        {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <div className="flex gap-1">
          <input ref={at} name="at" placeholder="0:00" aria-label="Time in the film" className="w-20 rounded border border-line px-2 py-1 font-mono text-sm" />
          <button type="button" onClick={stamp} className="min-h-11 min-w-11 rounded border border-line px-2 text-sm" title="Use current time" aria-label="Use the current time">⏱</button>
        </div>
        <input name="body" required maxLength={2000} placeholder="Note on this moment, e.g. 'trim the pause here'" className="rounded border border-line px-2 py-1 text-sm" />
        <button className="rounded-full bg-night-900 px-3 py-1 text-sm text-white">Add note</button>
        {replaceAction && (
          // Pause on a shot that mustn't be in the film; the next version shows other footage from this story there.
          <button formAction={replaceAction} formNoValidate onClick={() => { if (at.current && !at.current.value) stamp(); }} className="rounded-full border border-ink px-3 py-1 text-sm" data-testid="replace-picture" title="Pause on the moment first. The sound stays the same.">Replace the picture here</button>
        )}
      </form>
    </div>
  );
}

/** Timecode buttons elsewhere on the page jump the player to a moment. */
export function SeekButton({ at, children }: { at: number; children: React.ReactNode }) {
  return (
    <button type="button" className="font-mono text-xs underline" onClick={() => (window as unknown as { __reviewSeek?: (s: number) => void }).__reviewSeek?.(at)}>
      {children}
    </button>
  );
}
