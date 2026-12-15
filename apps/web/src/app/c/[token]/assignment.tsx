"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as tus from "tus-js-client";

export interface ShotCardData {
  id: string;
  key: string;
  shotType: string;
  status: "essential" | "helpful" | "optional";
  waived: boolean;
  title: string;
  diagram: string;
  whatToFilm: string;
  why: string;
  duration: { min: number; ideal: number };
  framing: string;
  audio: string;
  tips: string[];
  alternatives: string[];
  technical: string;
  questions: Array<{ id: string; question: string; followUps: string[] }>;
}

interface Finding {
  code: string;
  severity: "failure" | "warning";
  message: string;
  advice?: string;
}
interface MediaRow {
  id: string;
  original_name: string;
  size_bytes: number | null;
  role: string;
  status: string;
  check_report: { findings?: Finding[] } | null;
  comment: string | null;
  description?: string | null;
}
interface LinkRow {
  media_id: string;
  requirement_id: string;
}
interface Progress {
  name: string;
  sent: number;
  total: number;
  state: "uploading" | "paused" | "error" | "done";
  message?: string;
  requirementIds: string[];
  /** Voiceover or music slot this upload fills, so it shows there and not in the footage list. */
  slot?: string;
}

type SoundExtra = { role: "voiceover"; part: "opening" | "closing" } | { role: "music"; rightsConfirmed: true };

const STATUS_LABEL = { essential: "Essential", helpful: "Helpful", optional: "Optional" } as const;
const CHUNK = 6 * 1024 * 1024; // Supabase resumable uploads use 6 MB chunks

export function ContributorAssignment(p: {
  token: string;
  associationName: string;
  illustrative: boolean;
  brandColour: string;
  title: string;
  summary: string;
  safety: string[];
  cards: ShotCardData[];
  initialMedia: MediaRow[];
  initialLinks: LinkRow[];
  submittedAt: string | null;
  lastJobStatus: string | null;
  /** Leadership demo: everything stays in this browser. Nothing is uploaded, stored or processed. */
  simulate?: boolean;
  /** The footage already exists: lead with one place to add every file, not the shot-by-shot guide. */
  haveFootage?: boolean;
  /** Largest single file the server accepts; checked here first so nobody waits for an upload that will fail. */
  maxUploadBytes?: number;
  /** The story asks for a voiceover: the brief's script to read, with tips. */
  voiceover?: { opening: string; closing: string; notes: string[] };
  /** The story asks for music. musicLink: a link the editor already gave. */
  music?: { musicLink?: string | null };
}) {
  const [media, setMedia] = useState(p.initialMedia);
  const [links, setLinks] = useState(p.initialLinks);
  const [uploads, setUploads] = useState<Record<string, Progress>>({});
  const [consent, setConsent] = useState(false);
  const [submit, setSubmit] = useState<{ state: "idle" | "sending" | "started" | "missing" | "already"; missing?: string[] }>({ state: p.submittedAt && p.lastJobStatus ? "started" : "idle" });
  const [online, setOnline] = useState(true);
  // Professional crews see the short version: no beginner tips, technical notes shown inline.
  const [pro, setPro] = useState(false);
  useEffect(() => setPro(localStorage.getItem("studio-pro") === "1"), []);
  const togglePro = () => setPro((v) => { localStorage.setItem("studio-pro", v ? "0" : "1"); return !v; });
  const api = `/api/contributor/${p.token}`;
  const active = useRef<Record<string, { start: () => void }>>({});

  const refresh = useCallback(async () => {
    if (p.simulate) return;
    const r = await fetch(`${api}/status`, { cache: "no-store" });
    if (!r.ok) return;
    const s = await r.json();
    setMedia(s.media);
    setLinks(s.links);
  }, [api, p.simulate]);

  useEffect(() => {
    const t = setInterval(refresh, 5000);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    setOnline(navigator.onLine);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [refresh]);

  const startTus = useCallback(
    (file: File, mediaId: string, target: { endpoint: string; signature: string; bucket: string; objectName: string; anonKey: string }, requirementIds: string[], slot?: string) => {
      const set = (patch: Partial<Progress>) => setUploads((u) => ({ ...u, [mediaId]: { ...(u[mediaId] ?? { name: file.name, sent: 0, total: file.size, state: "uploading", requirementIds, ...(slot ? { slot } : {}) }), ...patch } }));
      set({ state: "uploading" });
      const up = new tus.Upload(file, {
        endpoint: target.endpoint,
        chunkSize: CHUNK,
        retryDelays: [0, 1000, 3000, 5000, 10000, 20000, 30000],
        headers: { "x-signature": target.signature, apikey: target.anonKey },
        uploadDataDuringCreation: true,
        removeFingerprintOnSuccess: true,
        // Resume across page reloads: the fingerprint ties this file to this media row.
        fingerprint: async (f) => ["studio", mediaId, (f as File).name, (f as File).size, (f as File).lastModified].join("-"),
        metadata: { bucketName: target.bucket, objectName: target.objectName, contentType: file.type || "application/octet-stream", cacheControl: "3600" },
        onProgress: (sent, total) => set({ sent, total }),
        onError: async (err) => {
          const status = (err as tus.DetailedError).originalResponse?.getStatus?.();
          if (status === 403 || status === 401) {
            // Signature expired during a long interruption: get a fresh one and carry on from where we were.
            const r = await fetch(`${api}/uploads/${mediaId}/sign`, { method: "POST" });
            if (r.ok) {
              const j = await r.json();
              if (j.upload) return startTus(file, mediaId, j.upload, requirementIds);
            }
          }
          set({ state: "error", message: "The upload stopped. It will continue from where it stopped when you tap Retry." });
        },
        onSuccess: async () => {
          set({ state: "done", sent: file.size });
          for (let i = 0; i < 5; i++) {
            const r = await fetch(`${api}/uploads/${mediaId}/complete`, { method: "POST" });
            if (r.ok) break;
            await new Promise((res) => setTimeout(res, 1500));
          }
          refresh();
        },
      });
      active.current[mediaId] = up;
      up.findPreviousUploads().then((prev) => {
        if (prev.length) up.resumeFromPreviousUpload(prev[0]!);
        up.start();
      });
    },
    [api, refresh],
  );

  // R2: the file goes up in parts, three at a time, each to a short-lived signed URL. A part that
  // fails is retried; Retry (or a later attempt) skips parts already stored.
  const startParts = useCallback(
    (file: File, mediaId: string, target: { uploadId: string; partSize: number }, requirementIds: string[], slot?: string) => {
      const set = (patch: Partial<Progress>) => setUploads((u) => ({ ...u, [mediaId]: { ...(u[mediaId] ?? { name: file.name, sent: 0, total: file.size, state: "uploading", requirementIds, ...(slot ? { slot } : {}) }), ...patch } }));
      const count = Math.max(1, Math.ceil(file.size / target.partSize));
      const sentByPart = new Map<number, number>();
      const report = () => set({ sent: [...sentByPart.values()].reduce((t, n) => t + n, 0), total: file.size });
      const sizeOf = (n: number) => Math.min(target.partSize, file.size - (n - 1) * target.partSize);
      const urlsFor = async (numbers: number[]) => {
        const r = await fetch(`${api}/uploads/${mediaId}/parts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uploadId: target.uploadId, partNumbers: numbers }) });
        if (!r.ok) throw new Error(String(r.status));
        return (await r.json()) as { urls?: Record<string, string>; done?: number[]; alreadyComplete?: boolean };
      };
      const put = (url: string, n: number) =>
        new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("PUT", url);
          xhr.upload.onprogress = (e) => { sentByPart.set(n, e.loaded); report(); };
          xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(String(xhr.status))));
          xhr.onerror = () => reject(new Error("network"));
          xhr.send(file.slice((n - 1) * target.partSize, (n - 1) * target.partSize + sizeOf(n)));
        });
      const run = async () => {
        set({ state: "uploading", message: undefined });
        try {
          const first = await urlsFor([]);
          if (first.alreadyComplete) return set({ state: "done", sent: file.size });
          const done = new Set(first.done ?? []);
          for (const n of done) sentByPart.set(n, sizeOf(n));
          report();
          const queue = Array.from({ length: count }, (_, i) => i + 1).filter((n) => !done.has(n));
          const worker = async () => {
            for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
              for (let attempt = 0; ; attempt++) {
                try {
                  const { urls } = await urlsFor([n]); // a fresh URL each try, so a long stall never leaves an expired one
                  if (urls?.[n]) await put(urls[n]!, n);
                  break;
                } catch (e) {
                  sentByPart.set(n, 0);
                  if (attempt >= 6) throw e;
                  await new Promise((res) => setTimeout(res, [1000, 3000, 5000, 10000, 20000, 30000][attempt]));
                }
              }
            }
          };
          await Promise.all([worker(), worker(), worker()]);
          set({ state: "done", sent: file.size });
          for (let i = 0; i < 5; i++) {
            const r = await fetch(`${api}/uploads/${mediaId}/complete`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ uploadId: target.uploadId }) });
            if (r.ok) break;
            await new Promise((res) => setTimeout(res, 1500));
          }
          refresh();
        } catch {
          set({ state: "error", message: "The upload stopped. It will continue from where it stopped when you tap Retry." });
        }
      };
      active.current[mediaId] = { start: () => void run() };
      void run();
    },
    [api, refresh],
  );

  const simulateAdd = useCallback((files: FileList | File[], requirementIds: string[]) => {
    for (const file of Array.from(files)) {
      const id = `sim-${Math.random().toString(36).slice(2, 10)}`;
      const total = Math.max(file.size, 1);
      setUploads((u) => ({ ...u, [id]: { name: file.name, sent: 0, total, state: "uploading", requirementIds } }));
      let k = 0;
      const t = setInterval(() => {
        k += 1;
        setUploads((u) => ({ ...u, [id]: { ...u[id]!, sent: Math.min(total, Math.round((total * k) / 8)), state: k >= 8 ? "done" : "uploading" } }));
        if (k < 8) return;
        clearInterval(t);
        setMedia((m) => [...m, { id, original_name: file.name, size_bytes: file.size, role: "supporting", status: "checking", check_report: null, comment: null }]);
        setLinks((l) => [...l, ...requirementIds.map((r) => ({ media_id: id, requirement_id: r }))]);
        setTimeout(() => setMedia((m) => m.map((x) => (x.id === id ? { ...x, status: "checked", check_report: { findings: [] } } : x))), 1200);
      }, 250);
    }
  }, []);

  const addFiles = useCallback(
    async (files: FileList | File[], requirementIds: string[], extra?: SoundExtra) => {
      const max = p.maxUploadBytes;
      const slot = extra ? (extra.role === "voiceover" ? `vo-${extra.part}` : "music") : undefined;
      const fits = Array.from(files).filter((file) => {
        if (!max || file.size <= max) return true;
        const mb = max >= 1024 ** 3 ? `${+(max / 1024 ** 3).toFixed(1)} GB` : `${Math.round(max / 1024 ** 2)} MB`;
        setUploads((u) => ({ ...u, [`err-${file.name}`]: { name: file.name, sent: 0, total: file.size, state: "error", message: `This file is larger than the ${mb} limit, so it was not sent. Please film a shorter clip or ask your coordinator.`, requirementIds, ...(slot ? { slot } : {}) } }));
        return false;
      });
      if (p.simulate) return simulateAdd(fits, requirementIds);
      for (const file of fits) {
        const r = await fetch(`${api}/uploads`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: file.name, size: file.size, mime: file.type, requirementIds, ...(extra ?? {}) }) });
        const j = await r.json();
        if (!r.ok) {
          setUploads((u) => ({ ...u, [`err-${file.name}`]: { name: file.name, sent: 0, total: file.size, state: "error", message: j.error, requirementIds, ...(slot ? { slot } : {}) } }));
          continue;
        }
        if (j.upload?.kind === "parts") startParts(file, j.mediaId, j.upload, requirementIds, slot);
        else startTus(file, j.mediaId, j.upload, requirementIds, slot);
      }
      refresh();
    },
    [api, refresh, startTus, startParts, p.simulate, simulateAdd, p.maxUploadBytes],
  );

  const retry = (id: string) => active.current[id]?.start();

  const removeTake = async (id: string) => {
    if (p.simulate) {
      setMedia((m) => m.filter((x) => x.id !== id));
      setLinks((l) => l.filter((x) => x.media_id !== id));
      return;
    }
    await fetch(`${api}/uploads/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ remove: true }) });
    refresh();
  };

  const finish = async () => {
    setSubmit({ state: "sending" });
    if (p.simulate) {
      const missing = p.cards.filter((c) => c.status === "essential" && !c.waived && !mediaFor(c.id).some((m) => m.status !== "unusable")).map((c) => c.whatToFilm);
      setSubmit(missing.length ? { state: "missing", missing } : { state: "started" });
      return;
    }
    const r = await fetch(`${api}/submit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ consent: true }) });
    const j = await r.json();
    if (j.started) setSubmit({ state: "started" });
    else if (j.alreadyRunning) setSubmit({ state: "already" });
    else setSubmit({ state: "missing", missing: j.missing });
  };

  const mediaFor = (reqId: string) => media.filter((m) => links.some((l) => l.requirement_id === reqId && l.media_id === m.id));
  const essential = p.cards.filter((c) => c.status === "essential");
  const covered = essential.filter((c) => c.waived || mediaFor(c.id).some((m) => m.status !== "unusable")).length;
  const stillNeeded = essential.map((c, i) => ({ c, n: i + 1 })).filter(({ c }) => !c.waived && !mediaFor(c.id).some((m) => m.status !== "unusable"));
  const received = media.filter((m) => m.status !== "unusable" && m.status !== "uploading").length;
  const uploading = Object.values(uploads).some((u) => u.state === "uploading");
  const isSound = (m: MediaRow) => m.role === "voiceover" || m.role === "music";
  const unlinked = media.filter((m) => !isSound(m) && !links.some((l) => l.media_id === m.id));
  const soundSection = (p.voiceover || p.music) && (
    <SoundSection
      voiceover={p.voiceover}
      music={p.music}
      media={media.filter(isSound)}
      uploads={Object.entries(uploads).filter(([, u]) => u.slot)}
      onAdd={(f, extra) => addFiles(f, [], extra)}
      onRetry={retry}
      onRemove={removeTake}
    />
  );

  // Inside the demo page the layout already provides <main>.
  const Root = p.simulate ? "div" : "main";
  const bulk = (
      <section className={p.haveFootage ? "mx-3 mt-4 border-y-2 border-ink py-4" : "mx-3 mt-6 border-t border-line py-4"} data-testid="bulk-upload">
        <h2 className={p.haveFootage ? "text-xl font-bold tracking-tight" : "font-medium"}>{p.haveFootage ? "Add your footage" : "Something we didn’t ask for?"}</h2>
        <p className="mt-1 text-sm text-ink-soft">{p.haveFootage ? "Add the interview and any other clips in one go. Clips are matched to the shot list below automatically; you don’t need to label each one." : "Filmed a better moment than the list, or delivering a crew’s files? Add them here. The editor sorts clips to shots, so you don’t need to label each one."}</p>
        <FilePicker label={p.haveFootage ? "Choose files" : "Add other footage"} multiple primary={p.haveFootage} onPick={(f) => addFiles(f, [])} />
        {unlinked.length > 0 && <p className="mt-2 text-sm text-ink-soft">{unlinked.length} file(s) added without a shot. That&apos;s fine.</p>}
        {Object.entries(uploads)
          .filter(([, u]) => u.requirementIds.length === 0 && !u.slot)
          .map(([id, u]) => (
            <UploadRow key={id} id={id} u={u} onRetry={retry} />
          ))}
      </section>
  );

  return (
    <Root className="mx-auto max-w-xl pb-44">
      <header className="px-5 pt-5 pb-4 [@media(max-height:700px)]:pt-3 [@media(max-height:700px)]:pb-3" style={{ borderTop: `6px solid ${p.brandColour}` }}>
        <p className="text-sm font-medium text-ink-soft">{p.associationName}</p>
        <h1 className="mt-1 font-bold tracking-tight text-[1.7rem] leading-tight [@media(max-height:700px)]:text-xl">{p.title}</h1>
        {p.illustrative && !p.simulate && <p className="mt-2 inline-block rounded bg-ochre-soft px-2 py-0.5 text-xs font-medium">Illustrative demonstration assignment</p>}
        {p.simulate && <p className="mt-2 rounded border border-ochre bg-ochre-soft p-2 text-xs [@media(max-height:700px)]:p-1.5">Simulated demo: pick any video or photo to see what a contributor sees. Nothing is uploaded, stored or processed; files stay on this device.</p>}
        <p className="mt-2 text-sm font-medium" data-testid="time-estimate">{essential.length} essential shot{essential.length === 1 ? "" : "s"}{p.haveFootage ? "" : ` · about ${Math.max(10, essential.length * 5 + 5)} minutes`}</p>
        {!p.haveFootage && !pro && <p className="mt-1 text-xs"><a href="/guide/mobile-filming" target="_blank" className="underline">New to filming on a phone? The 2-minute guide</a></p>}
        <details className="mt-2 text-[15px] leading-relaxed text-ink-soft [@media(max-height:700px)]:text-sm">
          <summary className="cursor-pointer">{firstSentence(p.summary)}</summary>
          <p className="mt-1">{p.summary}</p>
        </details>
        <div className="mt-4 [@media(max-height:700px)]:mt-2" aria-live="polite" data-testid="progress">
          <p className="text-base font-semibold" data-testid="progress-count">
            {covered} of {essential.length} essential shot{essential.length === 1 ? "" : "s"} received
          </p>
          <div className="mt-1.5 h-2 rounded-full bg-line" aria-hidden="true">
            <div className="h-2 rounded-full transition-all" style={{ width: `${essential.length ? (covered / essential.length) * 100 : 100}%`, background: p.brandColour }} />
          </div>
          {stillNeeded.length > 0 ? (
            <p className="mt-1.5 text-sm" data-testid="still-needed">
              <span className="font-medium">Still needed:</span> {stillNeeded.map(({ c, n }) => `${n}. ${c.title.toLowerCase()}`).join(" · ")}
            </p>
          ) : (
            <p className="mt-1.5 text-sm font-medium text-ok" data-testid="all-received">Every essential shot is in. Add extras if you have time, then press I&apos;ve finished. The editor still watches every clip before using it.</p>
          )}
        </div>
        {!p.haveFootage && (
          <button type="button" onClick={togglePro} aria-pressed={pro} className="mt-3 inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm" data-testid="pro-toggle">
            <span aria-hidden="true" className={`inline-block h-3 w-3 rounded-full border border-ink ${pro ? "bg-ink" : ""}`} />
            I film professionally: show the short version
          </button>
        )}
        {!online && <p className="mt-3 rounded bg-alert-soft px-3 py-2 text-sm">You are offline. Uploads will continue when you reconnect.</p>}
      </header>

      {submit.state === "started" && <Finished simulate={!!p.simulate} received={received} />}

      {p.haveFootage ? bulk : !pro && <TestRecording />}

      {/* The shots we can't make the film without come first and large; the rest wait under "if you have time". */}
      <h2 className="mx-3 text-base font-bold leading-6 tracking-tight" data-testid="must-have">{essential.length} shot{essential.length === 1 ? "" : "s"} we need</h2>
      <ol className="mt-2 space-y-4 px-3">
        {p.cards.filter((c) => c.status === "essential").map((c, i) => (
          <li key={c.id}>
            <ShotCard pro={pro} card={c} index={i + 1} media={mediaFor(c.id)} uploads={Object.entries(uploads).filter(([, u]) => u.requirementIds.includes(c.id))} onAdd={(f) => addFiles(f, [c.id])} onRetry={retry} onRemove={removeTake} />
          </li>
        ))}
      </ol>
      {p.cards.some((c) => c.status !== "essential") && (
        <details className="mx-3 mt-6 border-t border-line pt-3" data-testid="if-time" open={covered === essential.length && essential.length > 0}>
          <summary className="cursor-pointer py-2 text-base font-semibold">If you have time: {p.cards.filter((c) => c.status !== "essential").length} more</summary>
          <ol className="mt-3 space-y-4">
            {p.cards.filter((c) => c.status !== "essential").map((c, i) => (
              <li key={c.id}>
                <ShotCard pro={pro} card={c} index={essential.length + i + 1} media={mediaFor(c.id)} uploads={Object.entries(uploads).filter(([, u]) => u.requirementIds.includes(c.id))} onAdd={(f) => addFiles(f, [c.id])} onRetry={retry} onRemove={removeTake} />
              </li>
            ))}
          </ol>
        </details>
      )}

      {!p.haveFootage && bulk}

      {soundSection}

      <section className="mx-3 mt-6 border-t border-line py-4">
        <h2 className="font-medium">Before you finish</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
          {p.safety.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        {submit.state === "missing" && (
          <div className="mt-3 rounded bg-alert-soft p-3 text-sm" role="alert">
            <p className="font-medium">Something needs attention</p>
            <p className="mt-1">Still needed: {submit.missing?.join("; ")}</p>
          </div>
        )}
        {submit.state === "started" && <p className="mt-3 rounded bg-ok-soft p-3 text-sm">{p.simulate ? "Sent (in the demo, nothing left this device)." : "Sent. You can come back to this link to add another take."}</p>}
        {submit.state === "already" && <p className="mt-3 rounded bg-ok-soft p-3 text-sm">We already have this footage and the team is checking it. Add a new take first if you want to change something.</p>}
      </section>

      <div className="fixed inset-x-0 bottom-0 border-t border-line bg-paper/95 p-3 backdrop-blur [@media(max-height:700px)]:p-2">
        <div className="mx-auto max-w-xl">
          {submit.state !== "started" && (
            <label id="consent" className="mb-2 flex items-start gap-2 text-xs leading-snug [@media(max-height:700px)]:mb-1">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ink" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>Everyone filmed, and the organisation featured, agreed to take part, and {p.associationName} may use this footage to make the story.</span>
            </label>
          )}
          <button disabled={!consent || uploading || submit.state === "sending"} onClick={finish} aria-describedby="finish-why" className="w-full rounded-full bg-night-900 py-3.5 text-base font-medium text-white disabled:opacity-40 [@media(max-height:700px)]:py-2.5">
            {uploading ? "Uploading… keep this page open" : submit.state === "sending" ? "Sending…" : "I've finished"}
          </button>
          {!consent && !uploading && submit.state !== "started" && (
            <p id="finish-why" className="sr-only">Tick the box above to finish.</p>
          )}
        </div>
      </div>
    </Root>
  );
}

/** Where one shot stands, in the contributor's words. Uploading is not the same as approved. */
function shotState(c: ShotCardData, media: MediaRow[], uploads: Array<[string, Progress]>): { label: string; tone: "todo" | "busy" | "ok" | "fix" } {
  if (c.waived) return { label: "Not needed now", tone: "ok" };
  if (uploads.some(([, u]) => u.state === "uploading")) return { label: "Uploading", tone: "busy" };
  const usable = media.filter((m) => m.status !== "unusable");
  if (!usable.length) return media.length ? { label: "Needs another take", tone: "fix" } : { label: "Not filmed yet", tone: "todo" };
  if (usable.some((m) => m.status === "checked" && !(m.check_report?.findings ?? []).length)) return { label: "Received · looks good", tone: "ok" };
  if (usable.some((m) => m.status === "checked")) return { label: "Received · see note", tone: "ok" };
  return { label: "Received · checking", tone: "busy" };
}

const SIDEWAYS = new Set(["wide-establishing", "medium-interview", "close-interview", "activity", "detail", "infrastructure", "context"]);

function ShotCard(props: { pro: boolean; card: ShotCardData; index: number; media: MediaRow[]; uploads: Array<[string, Progress]>; onAdd: (f: FileList) => void; onRetry: (id: string) => void; onRemove: (id: string) => void }) {
  const c = props.card;
  const done = c.waived || props.media.some((m) => m.status !== "unusable");
  const st = shotState(c, props.media, props.uploads);
  const len = c.duration.ideal >= 60 ? `${Math.max(1, Math.round(c.duration.min / 60))}–${Math.round(c.duration.ideal / 60)} min` : `${c.duration.min}–${c.duration.ideal} s`;
  return (
    <article className={`overflow-hidden rounded-lg border bg-card ${done ? "border-ok/40" : "border-line"}`} aria-labelledby={`shot-${c.id}`}>
      <div className={`grid gap-3 p-3 ${props.pro ? "grid-cols-[64px_1fr]" : "grid-cols-[112px_1fr]"}`}>
        {/* What a good shot looks like: an original framing sketch, not a photo to copy. */}
        <div className="shot-diagram rounded" dangerouslySetInnerHTML={{ __html: c.diagram }} />
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono text-ink-soft">{props.index}</span>
            <span className={`rounded px-1.5 py-0.5 font-medium ${c.status === "essential" ? "bg-ink text-white" : "bg-line"}`}>{STATUS_LABEL[c.status]}</span>
            <span data-testid="shot-state" className={`inline-flex items-center gap-1 font-medium ${st.tone === "ok" ? "text-ok" : st.tone === "fix" ? "text-alert" : st.tone === "busy" ? "text-ink" : "text-ink-soft"}`}>
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${st.tone === "ok" ? "bg-green-500" : st.tone === "fix" ? "bg-alert" : st.tone === "busy" ? "bg-night-700" : "border border-ink-soft"}`} />
              {st.label}
            </span>
          </div>
          <h2 id={`shot-${c.id}`} className="mt-1 font-semibold leading-snug">
            {c.title}
          </h2>
          <p className="mt-1 text-sm leading-snug">{c.whatToFilm}</p>
          <p className="mt-1 text-xs text-ink-soft" data-testid="shot-length">
            {len}{SIDEWAYS.has(c.shotType) ? " · phone sideways" : ""}
          </p>
        </div>
      </div>
      <div className="space-y-2 px-3 pb-3 text-sm">
        <p>
          <span className="font-medium">Framing: </span>
          {c.framing}
        </p>
        <p>
          <span className="font-medium">Sound: </span>
          {c.audio}
        </p>
        {!props.pro && (
          <ul className="list-disc pl-5 text-ink-soft">
            {c.tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
        {props.pro && <p className="text-ink-soft" data-testid="pro-technical">{c.technical}</p>}
        {c.questions.length > 0 && !props.pro && (
          <div className="border-l-4 border-ink bg-paper p-2" data-testid="interview-tips">
            <p className="font-medium">Before you press record</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-soft">
              <li>Find a quiet spot. Switch off fans or radios if you can.</li>
              <li>Ask one question at a time. Wait a second before and after each answer.</li>
              <li>Ask for full sentences: &ldquo;Before the pump came, the fields&hellip;&rdquo;, not just &ldquo;Diesel.&rdquo;</li>
              <li>If they tell you something better than the question, keep filming.</li>
            </ul>
          </div>
        )}
        {c.questions.length > 0 && (
          <details className="rounded bg-paper p-2" open>
            <summary className="cursor-pointer font-medium">Questions to ask ({c.questions.length})</summary>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5">
              {c.questions.map((q) => (
                <li key={q.id}>
                  {q.question}
                  {q.followUps.length > 0 && <span className="block text-xs text-ink-soft">If useful: {q.followUps.join(" ")}</span>}
                </li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-ink-soft">Let people answer in their own words, in full sentences. There are no right answers.</p>
          </details>
        )}
        <details className="text-ink-soft">
          <summary className="cursor-pointer">Why this shot{props.pro ? " and alternatives" : ", alternatives and technical tips"}</summary>
          <p className="mt-1">{c.why}</p>
          <p className="mt-1">If you can&apos;t film this: {c.alternatives.join("; ")}.</p>
          {!props.pro && <p className="mt-1">{c.technical}</p>}
        </details>
      </div>
      {props.media.length > 0 && (
        <ul className="border-t border-line">
          {props.media.map((m) => (
            <MediaFeedback key={m.id} m={m} onRemove={() => props.onRemove(m.id)} />
          ))}
        </ul>
      )}
      {props.uploads.filter(([id]) => !props.media.some((m) => m.id === id && m.status !== "uploading")).map(([id, u]) => (
        <UploadRow key={id} id={id} u={u} onRetry={props.onRetry} />
      ))}
      <div className="border-t border-line p-3">
        <FilePicker label={props.media.length ? "Add another take" : "Add footage"} primary={!done} accept={c.shotType === "document-graphic" ? "image/*,application/pdf,video/*" : "video/*,image/*"} onPick={props.onAdd} />
      </div>
    </article>
  );
}

function FilePicker(p: { label: string; onPick: (f: FileList) => void; multiple?: boolean; primary?: boolean; accept?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        className="sr-only"
        aria-label={p.label}
        tabIndex={-1}
        accept={p.accept ?? "video/*,image/*,audio/*,application/pdf"}
        multiple={p.multiple}
        onChange={(e) => {
          if (e.target.files?.length) p.onPick(e.target.files);
          e.target.value = "";
        }}
      />
      <button type="button" onClick={() => ref.current?.click()} className={`mt-2 w-full rounded-lg py-3 font-medium ${p.primary ? "bg-ink text-white" : "border border-ink"}`}>
        {p.label}
      </button>
    </>
  );
}

function UploadRow({ id, u, onRetry }: { id: string; u: Progress; onRetry: (id: string) => void }) {
  const pct = u.total ? Math.floor((u.sent / u.total) * 100) : 0;
  return (
    <div className="border-t border-line px-3 py-2 text-sm" aria-live="polite">
      <div className="flex justify-between gap-2">
        <span className="truncate">{u.name}</span>
        <span className="shrink-0 text-ink-soft">{u.state === "done" ? "Uploaded" : u.state === "error" ? (id.startsWith("err-") ? "Not sent" : "Stopped") : `${pct}%`}</span>
      </div>
      {u.state !== "done" && (
        <div className="mt-1 h-1.5 rounded-full bg-line">
          <div className="h-1.5 rounded-full bg-ink" style={{ width: `${pct}%` }} />
        </div>
      )}
      {u.state === "error" && (
        <div className="mt-1 flex items-center justify-between gap-2 text-alert">
          <span>{u.message}</span>
          {!id.startsWith("err-") && (
            <button className="shrink-0 rounded border border-alert px-2 py-1" onClick={() => onRetry(id)}>
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function MediaFeedback({ m, onRemove }: { m: MediaRow; onRemove: () => void }) {
  const findings = m.check_report?.findings ?? [];
  const failure = findings.find((f) => f.severity === "failure");
  return (
    <li className="px-3 py-2 text-sm">
      <div className="flex justify-between gap-2">
        <span className="truncate">{m.original_name}</span>
        <span className="shrink-0 text-ink-soft">{m.status === "checked" ? (findings.length ? "Checked" : "Looks good") : m.status === "unusable" ? "Can't be used" : m.status === "uploading" ? "Uploading" : "Checking…"}</span>
      </div>
      {failure && (
        <p className="mt-1 rounded bg-alert-soft p-2">
          {failure.message} {failure.advice}
        </p>
      )}
      {findings
        .filter((f) => f.severity === "warning")
        .map((f) => (
          <p key={f.code} className="mt-1 rounded bg-ochre-soft p-2">
            {f.message} {f.advice}
          </p>
        ))}
      <button className="mt-1 text-xs text-ink-soft underline" onClick={onRemove}>
        Don&apos;t use this take
      </button>
    </li>
  );
}

/** The finish line: what was sent and what happens next, so nobody wonders whether it worked. */
function Finished({ simulate, received }: { simulate: boolean; received: number }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "center" }), []);
  return (
    <section ref={ref} className="mx-3 mb-4 border-l-4 border-green-500 bg-card p-4" role="status" data-testid="finished">
      <p className="text-xl font-bold tracking-tight">✓ Thank you. Your footage is with the team.</p>
      <p className="mt-1 text-sm">{received} clip{received === 1 ? "" : "s"} received{simulate ? " (in this demo, nothing left your device)" : ""}.</p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-ink-soft">
        <li>The editor watches every clip and checks the facts.</li>
        <li>They make the first cut and send it to your organisation to approve.</li>
        <li>If a shot needs another take, you&apos;ll hear from them. This link still works.</li>
      </ol>
    </section>
  );
}

function firstSentence(t: string) {
  const m = t.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : t).trim();
}

/**
 * A 10-second practice clip, checked on this phone only: orientation, size, length and
 * whether sound was recorded. Nothing is uploaded.
 */
function TestRecording() {
  const [result, setResult] = useState<{ ok: string[]; fix: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const check = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    const url = URL.createObjectURL(f);
    const ok: string[] = [];
    const fix: string[] = [];
    try {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      v.src = url;
      await new Promise<void>((res, rej) => {
        v.onloadedmetadata = () => res();
        v.onerror = () => rej(new Error("unreadable"));
      });
      const w = v.videoWidth;
      const h = v.videoHeight;
      if (w && h) {
        if (w >= h) ok.push("Phone held sideways (landscape)");
        else fix.push("Turn the phone sideways: the film is landscape");
        if (Math.min(w, h) >= 1080) ok.push(`Sharp enough (${w}×${h})`);
        else fix.push(`Set the camera to 1080p or 4K (this was ${w}×${h})`);
      }
      if (Number.isFinite(v.duration) && v.duration < 5) fix.push("Record for about 10 seconds");
      if (f.size < 25 * 1024 * 1024) {
        try {
          const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new Ctx();
          const buf = await ctx.decodeAudioData(await f.arrayBuffer());
          const data = buf.getChannelData(0);
          let peak = 0;
          for (let i = 0; i < data.length; i += 64) peak = Math.max(peak, Math.abs(data[i]!));
          void ctx.close();
          if (peak > 0.05) ok.push("Sound recorded");
          else fix.push("Sound is very quiet: get closer, or use a clip-on microphone");
        } catch {
          fix.push("No sound found: check the microphone isn't covered");
        }
      }
    } catch {
      fix.push("This phone couldn't play the clip back. Try recording again.");
    } finally {
      URL.revokeObjectURL(url);
      setBusy(false);
      setResult({ ok, fix });
    }
  };
  return (
    <section className="mx-3 mb-4 rounded-lg border border-line bg-card px-4 py-3" data-testid="test-recording">
      <details>
        <summary className="cursor-pointer font-medium">Try a 10-second test first</summary>
        <p className="mt-1 text-sm text-ink-soft">Record yourself saying your name. We check it on this phone only; nothing is uploaded.</p>
        <label className="mt-3 inline-block cursor-pointer rounded-full border border-ink px-3 py-2 text-sm">
          {busy ? "Checking…" : "Record a test"}
          <input type="file" accept="video/*" capture="environment" className="sr-only" onChange={(e) => void check(e.target.files?.[0])} />
        </label>
        {result && (
          <ul className="mt-3 space-y-1 text-sm" aria-live="polite">
            {result.ok.map((t) => <li key={t} className="text-ok">✓ {t}</li>)}
            {result.fix.map((t) => <li key={t} className="text-alert">→ {t}</li>)}
            {result.fix.length === 0 && <li>Looks good. Go ahead and film.</li>}
          </ul>
        )}
      </details>
    </section>
  );
}

function SoundSection(p: {
  voiceover?: { opening: string; closing: string; notes: string[] };
  music?: { musicLink?: string | null };
  media: MediaRow[];
  uploads: Array<[string, Progress]>;
  onAdd: (f: FileList, extra: SoundExtra) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const [rights, setRights] = useState(false);
  const slot = (key: string, rows: MediaRow[]) => (
    <>
      {rows.length > 0 && <ul className="mt-2 divide-y divide-line border-y border-line">{rows.map((m) => <MediaFeedback key={m.id} m={m} onRemove={() => p.onRemove(m.id)} />)}</ul>}
      {p.uploads.filter(([, u]) => u.slot === key).map(([id, u]) => <UploadRow key={id} id={id} u={u} onRetry={p.onRetry} />)}
    </>
  );
  const vo = (part: "opening" | "closing") => p.media.filter((m) => m.role === "voiceover" && (m.description ?? "").endsWith(part));
  return (
    <section className="mx-3 mt-6 border-t border-line py-4" data-testid="sound-section">
      <h2 className="text-base font-bold tracking-tight">Voiceover and music</h2>
      {p.voiceover && (
        <div className="mt-3" data-testid="voiceover-slots">
          <p className="text-sm text-ink-soft">Read each part from the script and record it as its own audio file. Your phone&apos;s voice recorder app is fine.</p>
          {(["opening", "closing"] as const).map((part) => (
            <div key={part} className="mt-3 border-l-4 border-ink bg-card p-3">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">{part === "opening" ? "Opening, before anyone speaks" : "Closing, before the end card"}</p>
              <p className="mt-1 text-[15px] leading-relaxed" data-testid={`vo-script-${part}`}>{part === "opening" ? p.voiceover!.opening : p.voiceover!.closing}</p>
              {slot(`vo-${part}`, vo(part))}
              <FilePicker label={vo(part).length ? `Replace the ${part} recording` : `Upload the ${part} recording`} accept="audio/*,.m4a,.mp3,.wav,.aac" onPick={(f) => p.onAdd(f, { role: "voiceover", part })} />
            </div>
          ))}
          {p.voiceover.notes.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">{p.voiceover.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          )}
        </div>
      )}
      {p.music && (
        <div className="mt-4" data-testid="music-slot">
          <p className="text-sm font-semibold">Music</p>
          {p.music.musicLink ? (
            <p className="mt-1 text-sm text-ink-soft">The team has added a music link. Upload a file here only if you want to use a different track.</p>
          ) : (
            <p className="mt-1 text-sm text-ink-soft">Upload the track to play under the film. It gets quieter whenever someone speaks.</p>
          )}
          {slot("music", p.media.filter((m) => m.role === "music"))}
          <label className="mt-2 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ink" checked={rights} onChange={(e) => setRights(e.target.checked)} data-testid="music-rights" />
            <span>We have the right to use this music in the film (we own it, it is licensed to us, or its licence allows this use).</span>
          </label>
          {rights ? (
            <FilePicker label="Upload music" accept="audio/*,.m4a,.mp3,.wav,.aac" onPick={(f) => p.onAdd(f, { role: "music", rightsConfirmed: true })} />
          ) : (
            <p className="mt-2 text-xs text-ink-soft">Tick the box to upload a track.</p>
          )}
        </div>
      )}
    </section>
  );
}
