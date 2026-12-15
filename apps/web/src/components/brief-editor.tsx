"use client";
import { useState } from "react";
import { SubmitButton } from "./submit-button";

type Q = { id: string; question: string; followUps: string[]; purpose: string };
type S = { id: string; shotType: string; whatToFilm: string; editorialPurpose: string; supportsQuestionIds: string[]; status: "essential" | "helpful" | "optional" };
export interface EditableBrief { summary: string; centralQuestion: string; whyAudienceCares: string; angle: string; interviewQuestions: Q[]; shots: S[]; [k: string]: unknown }

const area = "mt-1 w-full rounded border border-line bg-card px-2 py-1.5 text-sm text-ink";

/**
 * The brief, editable in place. Saving makes a new version; nothing is shared until it is approved.
 * `shotOptions` comes from the server (the shot library), so this bundle carries no server code.
 */
export function BriefEditor(p: { brief: EditableBrief; shotOptions: { id: string; title: string; whatToFilm: string }[]; save: (f: FormData) => void; storyId: string }) {
  const [b, setB] = useState<EditableBrief>(p.brief);
  const set = <K extends keyof EditableBrief>(k: K, v: EditableBrief[K]) => setB((x) => ({ ...x, [k]: v }));
  const setQ = (i: number, v: Partial<Q>) => set("interviewQuestions", b.interviewQuestions.map((q, j) => (j === i ? { ...q, ...v } : q)));
  const setS = (i: number, v: Partial<S>) => set("shots", b.shots.map((s, j) => (j === i ? { ...s, ...v } : s)));
  const nextId = (prefix: string, xs: { id: string }[]) => `${prefix}${Math.max(0, ...xs.map((x) => Number(x.id.slice(1)) || 0)) + 1}`;
  const title = (t: string) => p.shotOptions.find((o) => o.id === t)?.title ?? t;
  const vo = b.voiceover as { opening: string; closing: string; notes: string[] } | undefined;
  const interviewOk = b.shots.some((s) => s.shotType === "medium-interview" && s.status === "essential");
  return (
    <form action={p.save} className="mt-4 space-y-5" data-testid="brief-editor">
      <input type="hidden" name="storyId" value={p.storyId} />
      <input type="hidden" name="content" value={JSON.stringify(b)} />
      <label className="block text-sm font-medium">The story in two lines
        <textarea rows={3} value={b.summary} onChange={(e) => set("summary", e.target.value)} className={area} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">Central question
          <textarea rows={2} value={b.centralQuestion} onChange={(e) => set("centralQuestion", e.target.value)} className={area} /></label>
        <label className="block text-sm font-medium">Why the audience cares
          <textarea rows={2} value={b.whyAudienceCares} onChange={(e) => set("whyAudienceCares", e.target.value)} className={area} /></label>
        <label className="block text-sm font-medium sm:col-span-2">Angle
          <textarea rows={2} value={b.angle} onChange={(e) => set("angle", e.target.value)} className={area} /></label>
      </div>

      <fieldset>
        <legend className="font-medium">Interview questions</legend>
        <ol className="mt-2 space-y-2">
          {b.interviewQuestions.map((q, i) => (
            <li key={q.id} className="flex items-start gap-2">
              <span className="mt-2 w-5 shrink-0 text-right text-sm text-ink-soft">{i + 1}.</span>
              <textarea aria-label={`Question ${i + 1}`} rows={2} value={q.question} onChange={(e) => setQ(i, { question: e.target.value })} className={`${area} mt-0`} />
              <button type="button" onClick={() => set("interviewQuestions", b.interviewQuestions.filter((_, j) => j !== i))} disabled={b.interviewQuestions.length <= 2} className="mt-1 rounded border border-line px-2 py-1 text-xs disabled:opacity-40" aria-label={`Remove question ${i + 1}`}>Remove</button>
            </li>
          ))}
        </ol>
        <button type="button" onClick={() => set("interviewQuestions", [...b.interviewQuestions, { id: nextId("q", b.interviewQuestions), question: "", followUps: [], purpose: "context" }])} className="mt-2 text-sm underline">Add a question</button>
        <p className="mt-1 text-xs text-ink-soft">Keep questions open: let the speaker say it in their own words, and never suggest the answer.</p>
      </fieldset>

      <fieldset>
        <legend className="font-medium">What to film</legend>
        <ul className="mt-2 space-y-3">
          {b.shots.map((s, i) => (
            <li key={s.id} className="rounded border border-line p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{title(s.shotType)}</span>
                <select aria-label={`How much shot ${i + 1} matters`} value={s.status} onChange={(e) => setS(i, { status: e.target.value as S["status"] })} className="rounded border border-line bg-card px-2 py-1 text-sm">
                  <option value="essential">Essential</option>
                  <option value="helpful">Helpful</option>
                  <option value="optional">Optional</option>
                </select>
                <button type="button" onClick={() => set("shots", b.shots.filter((_, j) => j !== i))} className="ml-auto rounded border border-line px-2 py-1 text-xs" aria-label={`Remove shot ${i + 1}`}>Remove</button>
              </div>
              <textarea aria-label={`What to film for shot ${i + 1}`} rows={2} value={s.whatToFilm} onChange={(e) => setS(i, { whatToFilm: e.target.value })} className={area} />
            </li>
          ))}
        </ul>
        <label className="mt-2 flex items-center gap-2 text-sm">Add a shot
          <select defaultValue="" onChange={(e) => {
            const o = p.shotOptions.find((x) => x.id === e.target.value);
            if (o) set("shots", [...b.shots, { id: nextId("s", b.shots), shotType: o.id, whatToFilm: o.whatToFilm, editorialPurpose: "Added by the editor.", supportsQuestionIds: [], status: "helpful" }]);
            e.target.value = "";
          }} className="rounded border border-line bg-card px-2 py-1">
            <option value="">Choose…</option>
            {p.shotOptions.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
        </label>
        {!interviewOk && <p role="alert" className="mt-2 text-sm text-alert">The interview must stay as an essential shot.</p>}
      </fieldset>

      {vo && (
        <fieldset data-testid="vo-editor">
          <legend className="font-medium">Voiceover script</legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium">Opening, before anyone speaks
              <textarea rows={3} value={vo.opening} onChange={(e) => set("voiceover", { ...vo, opening: e.target.value })} className={area} data-testid="vo-edit-opening" /></label>
            <label className="block text-sm font-medium">Closing, before the end card
              <textarea rows={3} value={vo.closing} onChange={(e) => set("voiceover", { ...vo, closing: e.target.value })} className={area} data-testid="vo-edit-closing" /></label>
          </div>
          <p className="mt-1 text-xs text-ink-soft">Only facts you can check. About two and a half words a second when read aloud.</p>
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending="Saving…" disabled={!interviewOk} className="rounded-full border border-ink px-4 py-2 text-sm font-medium disabled:opacity-40">Save changes</SubmitButton>
        <span className="text-xs text-ink-soft">Saving keeps the earlier version. Approve when it's right.</span>
      </div>
    </form>
  );
}
