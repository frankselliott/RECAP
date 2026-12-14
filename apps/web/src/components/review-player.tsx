"use client";
import { useEffect, useRef } from "react";

/**
 * Film player plus a timecoded note form. "Use current time" copies the playhead
 * into the note so feedback points at an exact moment.
 */
export function ReviewPlayer({ films, poster, action, hidden }: { films: Array<{ label: string; url: string }>; poster?: string; action: (f: FormData) => void | Promise<void>; hidden: Record<string, string> }) {
  const video = useRef<HTMLVideoElement>(null);
  const at = useRef<HTMLInputElement>(null);
  const seek = (s: number) => {
    if (video.current) {
      video.current.currentTime = s;
      void video.current.play();
    }
  };
  useEffect(() => {
    (window as unknown as { __reviewSeek?: (s: number) => void }).__reviewSeek = seek;
  });
  return (
    <div>
      {films[0] && (
        <video ref={video} src={films[0].url} poster={poster} controls playsInline preload="metadata" className="aspect-video w-full rounded bg-black" data-testid="review-video" />
      )}
      {films.length > 1 && (
        <p className="mt-2 text-sm">
          Other versions: {films.slice(1).map((f) => <a key={f.label} href={f.url} className="mr-3 underline" target="_blank" rel="noreferrer">{f.label}</a>)}
        </p>
      )}
      <form action={action} className="mt-4 grid gap-2 sm:grid-cols-[110px_1fr_auto]">
        {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <div className="flex gap-1">
          <input ref={at} name="at" placeholder="0:00" aria-label="Time in the film" className="w-16 rounded border border-line px-2 py-1 text-sm" />
          <button type="button" onClick={() => at.current && video.current && (at.current.value = `${Math.floor(video.current.currentTime / 60)}:${String(Math.floor(video.current.currentTime % 60)).padStart(2, "0")}`)} className="rounded border border-line px-1 text-xs" title="Use current time">⏱</button>
        </div>
        <input name="body" required maxLength={2000} placeholder="Note on this moment, e.g. 'trim the pause here'" className="rounded border border-line px-2 py-1 text-sm" />
        <button className="rounded bg-ink px-3 py-1 text-sm text-white">Add note</button>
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
