"use client";
import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import type { OrganisationProfile, Sourced } from "@studio/core";

type Capture = "guided-phone" | "film-crew";
type Answers = { story: string; audience: string; outcome: string; speaker: string; place: string; due: string; sensitivities: string };
type QKey = keyof Answers;

const STEPS = ["Organisation", "Products", "Filming", "Questions", "Check"] as const;

const QUESTIONS: Array<{ key: QKey; q: string; hint: string; required: boolean; multiline?: boolean; type?: "date" }> = [
  { key: "story", q: "What's the story, in a sentence?", hint: "What is happening, and why now.", required: true, multiline: true },
  { key: "audience", q: "Who needs to see it?", hint: "The people this film is for.", required: true },
  { key: "outcome", q: "What should they do or understand afterwards?", hint: "One clear takeaway or action.", required: true },
  { key: "speaker", q: "Who will speak on camera?", hint: "Name and role. They must agree before filming.", required: false },
  { key: "place", q: "Where will it be filmed?", hint: "The site the camera needs to see.", required: false },
  { key: "due", q: "When is it needed?", hint: "The date it should be ready to publish.", required: true, type: "date" },
  { key: "sensitivities", q: "Anything sensitive or off-limits?", hint: "Commercial figures, places not to film, people who can't appear. Leave blank if none.", required: false, multiline: true },
];

function inDays(n: number) {
  const d = new Date(Date.now() + n * 86400_000);
  return d.toISOString().slice(0, 10);
}

function Source({ s }: { s: Sourced }) {
  return (
    <a href={s.source.url} target="_blank" rel="noreferrer" className="text-xs text-ink-soft underline decoration-line underline-offset-2 hover:text-ink">
      {s.source.label}
    </a>
  );
}

function Primary({ children, disabled, onClick }: { children: React.ReactNode; disabled?: boolean; onClick?: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="rounded-full bg-green-500 px-5 py-2.5 text-[15px] font-semibold text-ink hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-40">
      {children}
    </button>
  );
}

function Back({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-full border border-ink px-4 py-2 text-sm">
      Back
    </button>
  );
}

function CreateButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button disabled={disabled || pending} className="rounded-full bg-green-500 px-6 py-3 text-base font-semibold text-ink hover:bg-green-600 disabled:cursor-not-allowed disabled:opacity-40" data-testid="create-story">
      {pending ? "Writing the brief…" : "Make the brief"}
    </button>
  );
}

export function NewStoryFlow({ orgs, action, idempotencyKey, error }: { orgs: OrganisationProfile[]; action: (f: FormData) => void | Promise<void>; idempotencyKey: string; error?: string }) {
  const [step, setStep] = useState(0);
  const [orgKey, setOrgKey] = useState<string | null>(null);
  const [products, setProducts] = useState<string[]>([]);
  const [capture, setCapture] = useState<Capture | null>(null);
  const [q, setQ] = useState(0);
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [touched, setTouched] = useState<Set<QKey>>(new Set());
  const org = orgs.find((o) => o.key === orgKey) ?? null;
  const picked = org ? org.products.filter((p) => products.includes(p.id)) : [];

  const guesses = useMemo<Answers | null>(() => {
    if (!org) return null;
    const first = picked[0];
    const speaker = org.people[0] ? `${org.people[0].name}, ${org.people[0].role}` : "";
    return { story: first?.storyGuess ?? "", audience: org.audienceGuess, outcome: org.outcomeGuess, speaker, place: first?.placeGuess ?? "", due: inDays(21), sensitivities: "" };
  }, [org, picked]);

  const pickOrg = (key: string) => {
    const o = orgs.find((x) => x.key === key)!;
    setOrgKey(key);
    setProducts(o.products.filter((p) => p.likely).map((p) => p.id));
    setAnswers(null);
    setTouched(new Set());
    setStep(1);
  };
  const startQuestions = () => {
    // Fill every answer the profile can guess; the person confirms or changes each one.
    if (!answers && guesses) setAnswers(guesses);
    setQ(0);
    setStep(3);
  };
  const a = answers ?? guesses;
  const missing: string[] = [];
  if (!org) missing.push("Organisation");
  if (org && !picked.length) missing.push("At least one product");
  if (!capture) missing.push("How it will be filmed");
  if (a) for (const qq of QUESTIONS) if (qq.required && (a[qq.key] ?? "").trim().length < (qq.key === "story" ? 10 : 3)) missing.push(qq.q.replace(/\?$/, ""));
  if (!a) missing.push("Answers");
  const unconfirmed = a ? QUESTIONS.filter((qq) => a[qq.key] && !touched.has(qq.key) && guesses && a[qq.key] === guesses[qq.key]).length : 0;
  const ready = missing.length === 0;
  const payload = org && a && capture ? JSON.stringify({ idempotencyKey, organisation: org.key, products, capture, answers: Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.trim() || undefined])) }) : "";

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        <ol className="flex flex-wrap border-b border-line text-xs font-semibold uppercase tracking-[0.08em]" aria-label="Steps" data-testid="flow-steps">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? "step" : undefined} className={`px-3 py-2 ${i === step ? "bg-green-500 text-ink [clip-path:polygon(0_0,100%_0,calc(100%-10px)_100%,0_100%)] pr-5" : i < step ? "text-ink-soft" : "text-ink-soft"}`}>
              {i < step ? "✓ " : `${i + 1} `}
              {s}
            </li>
          ))}
        </ol>
        {error && <p role="alert" className="mt-4 border-l-4 border-alert bg-alert-soft p-3 text-sm">{error}</p>}

        {step === 0 && (
          <section className="mt-6" aria-labelledby="h-org">
            <h1 id="h-org" className="text-3xl font-bold tracking-tight">Whose story is it?</h1>
            <p className="mt-2 max-w-[38rem] text-ink-soft">Pick the organisation. Story Studio already holds what&apos;s public about each one, so you only confirm what it knows.</p>
            <ul className="mt-6 divide-y divide-line border-y border-line bg-card" data-testid="org-list">
              {orgs.map((o, i) => (
                <li key={o.key}>
                  <button type="button" onClick={() => pickOrg(o.key)} className="grid w-full grid-cols-[48px_minmax(0,1fr)] gap-x-2 px-3 py-4 text-left hover:bg-paper">
                    <span className="font-mono text-sm text-ink-soft tabular">{String(i + 1).padStart(2, "0")}</span>
                    <span>
                      <span className="block text-lg font-semibold">{o.name}</span>
                      <span className="block text-sm text-ink-soft">{o.country}{o.formerly ? ` · formerly ${o.formerly}` : ""}</span>
                      <span className="mt-1 block text-sm">{o.oneLine}</span>
                      <span className="mt-2 flex flex-wrap gap-1.5 text-xs" aria-label="We already know">
                        <span className="py-0.5 font-semibold uppercase tracking-[0.08em] text-ink-soft">We already know</span>
                        {o.knownChips.map((c) => <span key={c} className="rounded-full bg-paper px-2 py-0.5">{c}</span>)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-ink-soft">Real organisations, public facts only, each with its source. They haven&apos;t reviewed this concept, so stories made here are illustrative. Something else? <a href="/stories/new/blank" className="underline">Start from scratch</a>.</p>
          </section>
        )}

        {step === 1 && org && (
          <section className="mt-6" aria-labelledby="h-prod">
            <h1 id="h-prod" className="text-3xl font-bold tracking-tight">Which products is it about?</h1>
            <p className="mt-2 max-w-[38rem] text-ink-soft">The likely ones are ticked from {org.name}&apos;s profile. Untick what doesn&apos;t belong. Each product adds its own shots to the brief.</p>
            <ul className="mt-6 divide-y divide-line border-y border-line bg-card" data-testid="product-list">
              {org.products.map((p) => {
                const on = products.includes(p.id);
                return (
                  <li key={p.id} className={on ? "border-l-[3px] border-green-500" : "border-l-[3px] border-transparent"}>
                    <label className="flex cursor-pointer gap-3 px-3 py-4">
                      <input type="checkbox" className="mt-1 size-5 accent-green-700" checked={on} onChange={() => setProducts((ps) => (on ? ps.filter((x) => x !== p.id) : [...ps, p.id]))} />
                      <span className="min-w-0">
                        <span className="block font-semibold">{p.name} <span className="ml-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">{p.category}</span></span>
                        <span className="block text-sm">{p.adds}</span>
                        <span className="mt-1 block text-sm text-ink-soft">{p.description.text} <Source s={p.description} /></span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex gap-3">
              <Back onClick={() => setStep(0)} />
              <Primary disabled={!picked.length} onClick={() => setStep(2)}>Next: how it&apos;s filmed</Primary>
            </div>
          </section>
        )}

        {step === 2 && org && (
          <section className="mt-6" aria-labelledby="h-cap">
            <h1 id="h-cap" className="text-3xl font-bold tracking-tight">How will it be filmed?</h1>
            <p className="mt-2 max-w-[38rem] text-ink-soft">You can change this later without losing your answers.</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2" role="radiogroup" aria-label="Filming method">
              {([
                ["guided-phone", "On a phone", "We send one link. People on site film on their phones, guided shot by shot, and the first cut builds itself as the shots arrive.", '<rect x="22" y="4" width="20" height="40" rx="4"/><circle cx="32" cy="38" r="2"/>'],
                ["film-crew", "Film crew", "Your crew gets a printable shot list and one upload link for the rushes. The first cut is made from what they deliver.", '<rect x="6" y="14" width="36" height="24" rx="3"/><path d="M42 22l14-8v24l-14-8z"/><circle cx="16" cy="8" r="5"/><circle cx="30" cy="8" r="5"/>'],
              ] as const).map(([id, label, consequence, icon]) => (
                <button key={id} type="button" role="radio" aria-checked={capture === id} onClick={() => setCapture(id)} className={`border bg-card p-5 text-left ${capture === id ? "border-green-500 outline outline-2 outline-green-500" : "border-line hover:border-ink"}`} data-testid={`capture-${id}`}>
                  <span aria-hidden className="block h-12 text-night-900" dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 64 48" width="64" height="48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>` }} />
                  <span className="mt-3 block text-lg font-semibold">{label}</span>
                  <span className="mt-1 block text-sm text-ink-soft">{consequence}</span>
                </button>
              ))}
            </div>
            {capture === "guided-phone" && (
              <p className="mt-4 border-l-4 border-green-500 bg-card p-3 text-sm" data-testid="mobile-guide-link">
                Filming on phones? Share the <a href="/guide/mobile-filming" target="_blank" className="font-semibold text-green-700 underline">mobile filming guide</a>: ten tips and the inexpensive kit that makes the biggest difference.
              </p>
            )}
            <div className="mt-6 flex gap-3">
              <Back onClick={() => setStep(1)} />
              <Primary disabled={!capture} onClick={startQuestions}>Next: a few questions</Primary>
            </div>
          </section>
        )}

        {step === 3 && org && a && (
          <section className="mt-6" aria-labelledby="h-q" data-testid="question">
            <p className="font-mono text-sm text-ink-soft tabular">{q + 1} of {QUESTIONS.length}</p>
            <h1 id="h-q" className="mt-1 text-3xl font-bold tracking-tight">{QUESTIONS[q]!.q}</h1>
            <p className="mt-2 text-ink-soft">{QUESTIONS[q]!.hint}</p>
            {(() => {
              const qq = QUESTIONS[q]!;
              const val = a[qq.key];
              const isGuess = !!guesses && !!val && val === guesses[qq.key] && !touched.has(qq.key);
              const set = (v: string) => {
                setAnswers({ ...a, [qq.key]: v });
                setTouched((t) => new Set(t).add(qq.key));
              };
              const cls = "mt-4 w-full border-0 border-b border-ink bg-card px-3 py-3 text-lg focus:border-b-2 focus:border-green-700 focus:outline-none";
              return (
                <>
                  {isGuess && <p className="mt-4 inline-block border border-ink px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em]">Suggested from what we know: check it</p>}
                  {qq.multiline ? (
                    <textarea key={qq.key} aria-label={qq.q} value={val} onChange={(e) => set(e.target.value)} rows={3} className={cls} autoFocus />
                  ) : (
                    <input key={qq.key} aria-label={qq.q} type={qq.type ?? "text"} value={val} onChange={(e) => set(e.target.value)} className={cls} autoFocus />
                  )}
                  {qq.key === "speaker" && org.people.length > 0 && (
                    <p className="mt-2 text-xs text-ink-soft">Named in public coverage: {org.people.map((p) => `${p.name} (${p.role})`).join("; ")}. <Source s={{ text: "", source: org.people[0]!.source }} /></p>
                  )}
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Back onClick={() => (q === 0 ? setStep(2) : setQ(q - 1))} />
                    <Primary onClick={() => (q === QUESTIONS.length - 1 ? setStep(4) : setQ(q + 1))}>{isGuess ? "Looks right" : "Next"}</Primary>
                    {!qq.required && (
                      <button type="button" onClick={() => { set(""); if (q === QUESTIONS.length - 1) setStep(4); else setQ(q + 1); }} className="px-2 text-sm text-ink-soft underline">
                        Skip
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </section>
        )}

        {step === 4 && org && a && (
          <section className="mt-6" aria-labelledby="h-check">
            <h1 id="h-check" className="text-3xl font-bold tracking-tight">Check, then make the brief</h1>
            <p className="mt-2 text-ink-soft">Everything below goes into the brief. You can edit the brief itself on the next screen.</p>
            <dl className="mt-6 divide-y divide-line border-y border-line bg-card text-sm">
              {[
                ["Organisation", org.name, 0],
                ["Products", picked.map((p) => p.name).join(", "), 1],
                ["Filming", capture === "film-crew" ? "Film crew" : "On a phone, guided", 2],
                ...QUESTIONS.map((qq, i) => [qq.q.replace(/\?$/, ""), a[qq.key] || (qq.required ? "Missing" : "Skipped"), 3 + i / 100] as const),
              ].map(([k, v, go]) => (
                <div key={String(k)} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] gap-3 px-3 py-3">
                  <dt className="text-ink-soft">{k}</dt>
                  <dd className={v === "Missing" ? "font-semibold text-ochre-ink" : ""}>{v}</dd>
                  <button type="button" className="text-xs underline" onClick={() => { const n = Number(go); if (n >= 3) { setQ(Math.round((n - 3) * 100)); setStep(3); } else setStep(n); }}>Change</button>
                </div>
              ))}
            </dl>
            <section className="mt-6 text-sm" aria-labelledby="h-known">
              <h2 id="h-known" className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Facts the brief will carry, each to be checked before publication</h2>
              <ul className="mt-2 space-y-1">
                {[org.recapLink, ...org.context.facts.slice(0, 3)].map((f) => <li key={f.text}>{f.text} <Source s={f} /></li>)}
              </ul>
            </section>
            <form action={action} className="mt-8 flex flex-wrap items-center gap-4">
              <input type="hidden" name="payload" value={payload} />
              <Back onClick={() => { setQ(QUESTIONS.length - 1); setStep(3); }} />
              <CreateButton disabled={!ready} />
              {!ready && <span className="text-sm text-ochre-ink">Still missing: {missing.join(", ")}.</span>}
            </form>
          </section>
        )}
      </div>

      <aside className="h-fit border-t-4 border-night-900 bg-card p-4 text-sm lg:sticky lg:top-4" aria-label="This story so far" data-testid="story-so-far">
        <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">This story so far</h2>
        <ul className="mt-3 divide-y divide-line">
          <Row label="Organisation" value={org?.name} />
          <Row label="Products" value={picked.length ? picked.map((p) => p.name).join(", ") : undefined} />
          <Row label="Filming" value={capture ? (capture === "film-crew" ? "Film crew" : "On a phone") : undefined} />
          <Row label="Answers" value={a && step >= 3 ? `${QUESTIONS.filter((qq) => a[qq.key]).length} of ${QUESTIONS.length}${unconfirmed ? `, ${unconfirmed} suggested` : ""}` : undefined} />
        </ul>
        <div className="mt-4" data-testid="whats-missing">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">What happens next</h3>
          {missing.length ? (
            <p className="mt-1"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-ochre" aria-hidden />Needs: {missing.slice(0, 3).join(", ")}{missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.</p>
          ) : (
            <p className="mt-1"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />Ready. Story Studio writes the brief and shot list; you check it and send the filming link.</p>
          )}
        </div>
        {org && (
          <div className="mt-4 border-t border-line pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Why it matters</h3>
            <p className="mt-1">{org.recapLink.text} <Source s={org.recapLink} /></p>
          </div>
        )}
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value?: string }) {
  return (
    <li className="flex justify-between gap-3 py-2">
      <span className="text-ink-soft">{label}</span>
      <span className={`text-right ${value ? "" : "text-ochre-ink"}`}>{value ?? "Not yet"}</span>
    </li>
  );
}
