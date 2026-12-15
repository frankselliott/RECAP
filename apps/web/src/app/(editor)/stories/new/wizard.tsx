"use client";
import { useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import type { OrganisationProfile, Sourced } from "@studio/core";

type Idea = { id: string; name: string; line: string };
type OutputOpt = { id: string; name: string; delivers: string };
type Role = "recap" | "member";

type Capture = "guided-phone" | "film-crew" | "existing-material";
const CAPTURE_LABEL: Record<Capture, string> = { "guided-phone": "On a phone, guided", "film-crew": "Film crew", "existing-material": "Footage we already have" };
type Answers = { story: string; audience: string; outcome: string; speaker: string; place: string; due: string; sensitivities: string };
type QKey = keyof Answers;

/** A human headline to start from; the editor can rewrite it. Never an internal label. */
function suggestHeadline(org: OrganisationProfile, idea: string, picked: Array<{ name: string }>): string {
  const what = picked.length ? picked.map((p) => p.name.toLowerCase()).join(" and ") : "clean energy";
  const c = org.country;
  const h: Record<string, string> = {
    milestone: `A milestone for ${what} in ${c}`,
    customer: `What ${what} changed for one customer in ${org.city}`,
    people: `The people building ${c}'s clean energy workforce`,
    partnership: `Working across borders on ${what} in ${c}`,
    barrier: `What's holding back ${what} in ${c}`,
    first: `A first for ${c}: ${what}`,
    community: `What ${what} means for a community in ${c}`,
    explainer: `${c}'s energy rules are changing. Here's what it means`,
  };
  const t = h[idea] ?? `A clean energy story from ${c}`;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const STEPS = ["You are", "Organisation", "Create", "Story", "Filming", "Questions", "Check"] as const;
const Q = 5;
const CHECK = 6;

const QUESTIONS: Array<{ key: QKey; q: string; hint: string; required: boolean; multiline?: boolean; type?: "date" }> = [
  { key: "story", q: "What's the story, in a sentence?", hint: "What is happening, and why now.", required: true, multiline: true },
  { key: "audience", q: "Who needs to see it?", hint: "The people this story is for.", required: true },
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

const H1 = "text-3xl font-bold tracking-tight";
const LEAD = "mt-2 max-w-[38rem] text-ink-soft";
const choice = (on: boolean) => `border bg-card p-5 text-left ${on ? "border-green-500 outline outline-2 outline-green-500" : "border-line hover:border-ink"}`;

export function NewStoryFlow({ orgs, ideas, outputs: outputOpts, action, idempotencyKey, error, startAs }: { orgs: OrganisationProfile[]; ideas: Idea[]; outputs: OutputOpt[]; action: (f: FormData) => void | Promise<void>; idempotencyKey: string; error?: string; startAs?: Role }) {
  // Coming from the front door, the side is already chosen, so the flow opens on the organisation.
  const [step, setStep] = useState(startAs ? 1 : 0);
  const [role, setRole] = useState<Role | null>(startAs ?? null);
  const [orgKey, setOrgKey] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<string[]>(["video"]);
  const [voiceover, setVoiceover] = useState(false);
  const [music, setMusic] = useState(false);
  const [idea, setIdea] = useState<string | null>(null);
  const [products, setProducts] = useState<string[]>([]);
  // Things to feature that aren't in the profile, written in by the person making the story.
  const [custom, setCustom] = useState<string[]>([]);
  const [customDraft, setCustomDraft] = useState("");
  const [capture, setCapture] = useState<Capture | null>(null);
  const [lang, setLang] = useState<string>("");
  const [storyLang, setStoryLang] = useState<string>("");
  const [q, setQ] = useState(0);
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [touched, setTouched] = useState<Set<QKey>>(new Set());
  const org = orgs.find((o) => o.key === orgKey) ?? null;
  const listed = org ? org.products.filter((p) => products.includes(p.id)) : [];
  // Text typed but not yet added still counts, so nobody loses it by moving on without pressing Add.
  const draft = customDraft.trim();
  const customAll = draft.length >= 2 && custom.length < 3 && !custom.includes(draft) ? [...custom, draft] : custom;
  const picked = [...listed, ...customAll.map((name) => ({ id: `custom:${name}`, name, placeGuess: undefined as string | undefined }))];
  const ideaObj = ideas.find((x) => x.id === idea) ?? null;
  const member = role === "member";

  // The profile informs the story only after the person has chosen what kind of story it is.
  const guesses = useMemo<Answers | null>(() => {
    if (!org || !idea) return null;
    const speaker = org.people[0] ? `${org.people[0].name}, ${org.people[0].role}` : "";
    const hint = (org.ideaHints as Record<string, string>)[idea] ?? "";
    return { story: hint, audience: org.audienceGuess, outcome: org.outcomeGuess, speaker, place: picked[0]?.placeGuess ?? org.placeGuess, due: inDays(21), sensitivities: "" };
  }, [org, idea, picked]);

  const reset = () => {
    setAnswers(null);
    setTouched(new Set());
  };
  const pickOrg = (key: string) => {
    const o = orgs.find((x) => x.key === key)!;
    if (key !== orgKey) {
      setProducts([]);
      setLang(o.language.code);
      setStoryLang(o.storyLanguages[0]?.code ?? o.language.code);
      reset();
    }
    setOrgKey(key);
    setStep(2);
  };
  const startQuestions = () => {
    if (!answers && guesses) setAnswers(guesses);
    setQ(0);
    setStep(Q);
  };
  const a = answers ?? guesses;
  const [headlineEdit, setHeadlineEdit] = useState<string | null>(null);
  const headline = headlineEdit ?? (org && idea ? suggestHeadline(org, idea, picked) : "");
  const missing: string[] = [];
  if (!role) missing.push("Who you are");
  if (!org) missing.push("Organisation");
  if (!outputs.length) missing.push("What to create");
  if (!idea) missing.push("Kind of story");
  if (!capture) missing.push("How it will be filmed");
  if (a && step >= Q) for (const qq of QUESTIONS) if (qq.required && (a[qq.key] ?? "").trim().length < (qq.key === "story" ? 10 : 3)) missing.push(qq.q.replace(/\?$/, ""));
  if (!a || step < Q) missing.push("Answers");
  const unconfirmed = a ? QUESTIONS.filter((qq) => a[qq.key] && !touched.has(qq.key) && guesses && a[qq.key] === guesses[qq.key]).length : 0;
  const ready = missing.length === 0;
  const payload =
    org && a && capture && role && idea
      ? JSON.stringify({ idempotencyKey, role, headline: headline.trim() || undefined, organisation: org.key, outputs, voiceover: outputs.includes("video") && voiceover, music: outputs.includes("video") && music, idea, products, custom: customAll, capture, interviewLanguage: lang || org.language.code, storyLanguage: storyLang || org.storyLanguages[0]?.code, answers: Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.trim() || undefined])) })
      : "";
  const storyLangObj = org?.storyLanguages.find((l) => l.code === (storyLang || org.storyLanguages[0]?.code));
  const storyLangName = storyLangObj ? `${storyLangObj.name}${storyLangObj.local !== storyLangObj.name ? ` (${storyLangObj.local})` : ""}` : "";
  const langLabel = org ? (lang === "en" ? "English" : `${org.language.name} (${org.language.local})`) : "";
  const extras = outputs.includes("video") ? [voiceover && "voiceover", music && "music"].filter(Boolean) : [];
  const outNames = outputOpts.filter((o) => outputs.includes(o.id)).map((o) => (o.id === "video" && extras.length ? `${o.name} with ${extras.join(" and ")}` : o.name));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div>
        <ol className="flex flex-wrap border-b border-line text-xs font-semibold uppercase tracking-[0.08em]" aria-label="Steps" data-testid="flow-steps">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? "step" : undefined} className={`px-3 py-2 ${i === step ? "bg-green-500 pr-5 text-ink [clip-path:polygon(0_0,100%_0,calc(100%-10px)_100%,0_100%)]" : "text-ink-soft"}`}>
              {i < step ? "✓ " : `${i + 1} `}
              {s}
            </li>
          ))}
        </ol>
        {error && <p role="alert" className="mt-4 border-l-4 border-alert bg-alert-soft p-3 text-sm">{error}</p>}

        {step === 0 && (
          <section className="mt-6" aria-labelledby="h-role">
            <h1 id="h-role" className={H1}>Who are you making this as?</h1>
            <p className={LEAD}>This sets who checks the brief and how the questions are worded. You can switch to see the other side.</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2" role="radiogroup" aria-label="Act as">
              {([
                ["recap", "RECAP team", "Tell a story about any member or partner. You approve the brief, then the organisation signs off the film."],
                ["member", "A member organisation", "Tell your own story. You answer a few questions; RECAP's editor checks the brief before anyone films."],
              ] as const).map(([id, label, consequence]) => (
                <button key={id} type="button" role="radio" aria-checked={role === id} onClick={() => { setRole(id); setStep(1); }} className={choice(role === id)} data-testid={`role-${id}`}>
                  <span className="block text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">Act as</span>
                  <span className="mt-1 block text-lg font-semibold">{label}</span>
                  <span className="mt-1 block text-sm text-ink-soft">{consequence}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="mt-6" aria-labelledby="h-org">
            <h1 id="h-org" className={H1}>{member ? "Which member are you?" : "Whose story is it?"}</h1>
            <p className={LEAD}>Story Studio already holds what&apos;s public about each organisation and its country, so later you only confirm what it knows.</p>
            <ul className="mt-6 divide-y divide-line border-y border-line bg-card" data-testid="org-list">
              {orgs.map((o, i) => (
                <li key={o.key}>
                  <button type="button" onClick={() => pickOrg(o.key)} className="grid w-full grid-cols-[48px_minmax(0,1fr)] gap-x-2 px-3 py-4 text-left hover:bg-paper">
                    <span className="font-mono text-sm text-ink-soft tabular">{String(i + 1).padStart(2, "0")}</span>
                    <span>
                      <span className="block text-lg font-semibold">{o.name}</span>
                      <span className="block text-sm text-ink-soft">
                        {o.city}, {o.country} <span lang={o.language.code}>· {o.countryLocal}</span> · speaks {o.language.name} (<span lang={o.language.code}>{o.language.local}</span>)
                      </span>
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
            <p className="mt-4 text-xs text-ink-soft">Real organisations named in RECAP&apos;s public Deal Hub, public facts only, each with its source. They haven&apos;t reviewed this concept, so stories made here are illustrative. Something else? <a href="/stories/new/blank" className="underline">Start from scratch</a>.</p>
            <div className="mt-6"><Back onClick={() => setStep(0)} /></div>
          </section>
        )}

        {step === 2 && org && (
          <section className="mt-6" aria-labelledby="h-out">
            <h1 id="h-out" className={H1}>What do you want to create?</h1>
            <p className={LEAD}>Tick as many as you need. They&apos;re all made from the same filmed interview, so ticking more doesn&apos;t mean more filming.</p>
            <ul className="mt-6 divide-y divide-line border-y border-line bg-card" data-testid="output-list">
              {outputOpts.map((o) => {
                const on = outputs.includes(o.id);
                return (
                  <li key={o.id} className={on ? "border-l-[3px] border-green-500" : "border-l-[3px] border-transparent"}>
                    <label className="flex cursor-pointer gap-3 px-3 py-4">
                      <input type="checkbox" className="mt-1 size-5 accent-green-700" checked={on} onChange={() => setOutputs((xs) => (on ? xs.filter((x) => x !== o.id) : [...xs, o.id]))} data-testid={`output-${o.id}`} />
                      <span className="min-w-0">
                        <span className="block font-semibold">{o.name}</span>
                        <span className="block text-sm text-ink-soft">{o.delivers}</span>
                      </span>
                    </label>
                    {o.id === "video" && on && (
                      <div className="ml-11 grid gap-2 pb-4 pr-3 sm:grid-cols-2" data-testid="video-extras">
                        <label className="flex cursor-pointer gap-3 border border-line p-3">
                          <input type="checkbox" className="mt-0.5 size-5 accent-green-700" checked={voiceover} onChange={() => setVoiceover((x) => !x)} data-testid="extra-voiceover" />
                          <span className="min-w-0">
                            <span className="block font-semibold">Voiceover</span>
                            <span className="block text-sm text-ink-soft">The brief includes a short script to read. Upload the recording with the footage and it opens and closes the film.</span>
                          </span>
                        </label>
                        <label className="flex cursor-pointer gap-3 border border-line p-3">
                          <input type="checkbox" className="mt-0.5 size-5 accent-green-700" checked={music} onChange={() => setMusic((x) => !x)} data-testid="extra-music" />
                          <span className="min-w-0">
                            <span className="block font-semibold">Music</span>
                            <span className="block text-sm text-ink-soft">Upload a track or paste a link to one you have the right to use. It plays under the film and dips when people speak.</span>
                          </span>
                        </label>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <fieldset className="mt-6" data-testid="story-language">
              <legend className="font-semibold">Language of the finished story</legend>
              <p className="text-sm text-ink-soft">Captions{outputs.some((x) => x !== "video") ? " and written pieces" : ""} come out in this language. If people speak another language on camera, the captions are translated and marked for a fluent speaker to check.</p>
              <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Language of the finished story">
                {org.storyLanguages.map((l) => (
                  <button key={l.code} type="button" role="radio" aria-checked={(storyLang || org.storyLanguages[0]?.code) === l.code} onClick={() => setStoryLang(l.code)} className={`border px-4 py-2 text-sm ${(storyLang || org.storyLanguages[0]?.code) === l.code ? "border-green-500 bg-card font-semibold outline outline-2 -outline-offset-2 outline-green-500" : "border-line bg-card hover:bg-paper"}`} data-testid={`story-lang-${l.code}`}>
                    {l.name}{l.local !== l.name && <span lang={l.code}> · {l.local}</span>}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="mt-6 flex gap-3">
              <Back onClick={() => setStep(1)} />
              <Primary disabled={!outputs.length} onClick={() => setStep(3)}>Next: the story</Primary>
            </div>
          </section>
        )}

        {step === 3 && org && (
          <section className="mt-6" aria-labelledby="h-idea">
            <h1 id="h-idea" className={H1}>What kind of story is it?</h1>
            <p className={LEAD}>Start broad. Once you pick one, Story Studio fills in the detail from what it knows about {org.name} and {org.country}.</p>
            <div className="mt-6 grid gap-px border border-line bg-line sm:grid-cols-2" role="radiogroup" aria-label="Kind of story" data-testid="idea-list">
              {ideas.map((x) => (
                <button key={x.id} type="button" role="radio" aria-checked={idea === x.id} onClick={() => { if (idea !== x.id) { setIdea(x.id); reset(); } }} className={`bg-card p-4 text-left ${idea === x.id ? "outline outline-2 -outline-offset-2 outline-green-500" : "hover:bg-paper"}`} data-testid={`idea-${x.id}`}>
                  <span className="block font-semibold">{x.name}</span>
                  <span className="block text-sm text-ink-soft">{x.line}</span>
                </button>
              ))}
            </div>
            {idea && (
              <div className="mt-6 border-l-4 border-green-500 bg-card p-4" data-testid="idea-informed">
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">What we know that fits</p>
                <p className="mt-1">{(org.ideaHints as Record<string, string>)[idea]}</p>
                <p className="mt-1 text-xs text-ink-soft">A suggestion from public sources. You&apos;ll check it on the next screens.</p>
                <fieldset className="mt-4">
                  <legend className="text-sm font-semibold">Anything specific to feature? <span className="font-normal text-ink-soft">Optional. Each adds its own shots.</span></legend>
                  <ul className="mt-2 grid gap-2 sm:grid-cols-2" data-testid="product-list">
                    {org.products.map((p) => {
                      const on = products.includes(p.id);
                      return (
                        <li key={p.id}>
                          <label className={`flex h-full cursor-pointer gap-2 border p-3 text-sm ${on ? "border-green-500" : "border-line"}`}>
                            <input type="checkbox" className="mt-0.5 size-4 accent-green-700" checked={on} onChange={() => { setProducts((ps) => (on ? ps.filter((x) => x !== p.id) : [...ps, p.id])); reset(); }} />
                            <span>
                              <span className="block font-semibold">{p.name}</span>
                              <span className="block text-ink-soft">{p.adds} <Source s={p.description} /></span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-3">
                    <label htmlFor="custom-feature" className="text-sm font-semibold">Something else? <span className="font-normal text-ink-soft">Write it in: a product, a site, a programme.</span></label>
                    <div className="mt-1 flex gap-2">
                      <input
                        id="custom-feature"
                        data-testid="custom-feature"
                        value={customDraft}
                        maxLength={80}
                        placeholder="e.g. the new installer training centre"
                        onChange={(e) => setCustomDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const v = customDraft.trim();
                            if (v.length >= 2 && custom.length < 3 && !custom.includes(v)) { setCustom((c) => [...c, v]); setCustomDraft(""); reset(); }
                          }
                        }}
                        className="min-w-0 flex-1 border-0 border-b-2 border-line bg-transparent px-0 py-2 text-sm focus:border-green-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        data-testid="custom-feature-add"
                        disabled={customDraft.trim().length < 2 || custom.length >= 3}
                        onClick={() => { const v = customDraft.trim(); if (!custom.includes(v)) { setCustom((c) => [...c, v]); reset(); } setCustomDraft(""); }}
                        className="rounded-full border-2 border-ink px-4 py-1.5 text-sm font-semibold disabled:opacity-40"
                      >Add</button>
                    </div>
                    {custom.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-2" data-testid="custom-list">
                        {custom.map((c) => (
                          <li key={c} className="inline-flex items-center gap-2 border border-green-500 px-3 py-1 text-sm">
                            {c}
                            <button type="button" aria-label={`Remove ${c}`} onClick={() => { setCustom((x) => x.filter((y) => y !== c)); reset(); }} className="text-ink-soft hover:text-ink">×</button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-1 text-xs text-ink-soft">Up to three. Each one adds a shot of it to the brief.</p>
                  </div>
                </fieldset>
              </div>
            )}
            <div className="mt-6 flex gap-3">
              <Back onClick={() => setStep(2)} />
              <Primary disabled={!idea} onClick={() => setStep(4)}>Next: how it&apos;s filmed</Primary>
            </div>
          </section>
        )}

        {step === 4 && org && (
          <section className="mt-6" aria-labelledby="h-cap">
            <h1 id="h-cap" className={H1}>How will it be filmed?</h1>
            <p className={LEAD}>You can change this later without losing your answers.</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-3" role="radiogroup" aria-label="Filming method">
              {([
                ["guided-phone", "On a phone", "We send one link. People on site film on their phones, guided shot by shot, and the first cut builds itself as the shots arrive.", '<rect x="22" y="4" width="20" height="40" rx="4"/><circle cx="32" cy="38" r="2"/>'],
                ["film-crew", "Film crew", "Your crew gets a printable shot list and one upload link for the rushes. The first cut is made from what they deliver.", '<rect x="6" y="14" width="36" height="24" rx="3"/><path d="M42 22l14-8v24l-14-8z"/><circle cx="16" cy="8" r="5"/><circle cx="30" cy="8" r="5"/>'],
                ["existing-material", "We already have footage", "Upload it straight after the brief is made. Nothing is sent to anyone; the brief is the checklist the cut is measured against.", '<path d="M8 40h48M32 8v24M22 22l10 10 10-10"/>'],
              ] as const).map(([id, label, consequence, icon]) => (
                <button key={id} type="button" role="radio" aria-checked={capture === id} onClick={() => setCapture(id)} className={choice(capture === id)} data-testid={`capture-${id}`}>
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
            <label className="mt-6 block max-w-md text-sm">
              <span className="font-semibold">Language on camera</span>
              <select value={lang || org.language.code} onChange={(e) => setLang(e.target.value)} className="mt-1 block w-full border border-line bg-card px-3 py-2" data-testid="language">
                <option value={org.language.code}>{org.language.name} ({org.language.local})</option>
                <option value="en">English</option>
              </select>
              <span className="mt-1 block text-xs text-ink-soft">People speak in the language they&apos;re most at ease in. Subtitles come from the transcript and are checked by a fluent speaker before anything is published.</span>
            </label>
            <div className="mt-6 flex gap-3">
              <Back onClick={() => setStep(3)} />
              <Primary disabled={!capture} onClick={startQuestions}>Next: a few questions</Primary>
            </div>
          </section>
        )}

        {step === Q && org && a && (
          <section className="mt-6" aria-labelledby="h-q" data-testid="question">
            <p className="font-mono text-sm text-ink-soft tabular">{q + 1} of {QUESTIONS.length}</p>
            <h1 id="h-q" className={`mt-1 ${H1}`}>{QUESTIONS[q]!.q}</h1>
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
                  {qq.key === "speaker" && org.people.length === 0 && <p className="mt-2 text-xs text-ink-soft">No spokesperson is named in public sources, so this is yours to fill in.</p>}
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Back onClick={() => (q === 0 ? setStep(4) : setQ(q - 1))} />
                    <Primary onClick={() => (q === QUESTIONS.length - 1 ? setStep(CHECK) : setQ(q + 1))}>{isGuess ? "Looks right" : "Next"}</Primary>
                    {!qq.required && (
                      <button type="button" onClick={() => { set(""); if (q === QUESTIONS.length - 1) setStep(CHECK); else setQ(q + 1); }} className="px-2 text-sm text-ink-soft underline">
                        Skip
                      </button>
                    )}
                  </div>
                </>
              );
            })()}
          </section>
        )}

        {step === CHECK && org && a && (
          <section className="mt-6" aria-labelledby="h-check">
            <h1 id="h-check" className={H1}>Check, then make the brief</h1>
            <p className="mt-2 text-ink-soft">Everything below goes into the brief. You can edit the brief itself on the next screen.</p>
            <label className="mt-6 block text-sm font-semibold" htmlFor="headline">Headline
              <span className="block font-normal text-ink-soft">What a reader would see. A suggestion to start from: make it yours.</span>
            </label>
            <input id="headline" data-testid="headline" value={headline} maxLength={110} onChange={(e) => setHeadlineEdit(e.target.value)} className="mt-2 w-full border-0 border-b-2 border-ink bg-transparent px-0 py-2 text-xl font-bold tracking-tight focus:border-green-700 focus:outline-none" />
            <dl className="mt-6 divide-y divide-line border-y border-line bg-card text-sm">
              {[
                ["Acting as", member ? "A member organisation" : "RECAP team", 0],
                ["Organisation", org.name, 1],
                ["Create", outNames.join(", "), 2],
                ["Story language", storyLangName, 2],
                ["Kind of story", `${ideaObj?.name ?? ""}${picked.length ? `, featuring ${picked.map((p) => p.name).join(", ")}` : ""}`, 3],
                ["Filming", `${capture ? CAPTURE_LABEL[capture] : ""}, in ${langLabel}`, 4],
                ...QUESTIONS.map((qq, i) => [qq.q.replace(/\?$/, ""), a[qq.key] || (qq.required ? "Missing" : "Skipped"), Q + i / 100] as const),
              ].map(([k, v, go]) => (
                <div key={String(k)} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto] gap-3 px-3 py-3">
                  <dt className="text-ink-soft">{k}</dt>
                  <dd className={v === "Missing" ? "font-semibold text-ochre-ink" : ""}>{v}</dd>
                  <button type="button" className="text-xs underline" onClick={() => { const n = Number(go); if (n >= Q) { setQ(Math.round((n - Q) * 100)); setStep(Q); } else setStep(n); }}>Change</button>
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
              <Back onClick={() => { setQ(QUESTIONS.length - 1); setStep(Q); }} />
              <CreateButton disabled={!ready} />
              {!ready && <span className="text-sm text-ochre-ink">Still missing: {missing.join(", ")}.</span>}
            </form>
          </section>
        )}
      </div>

      <aside className="h-fit border-t-4 border-night-900 bg-card p-4 text-sm lg:sticky lg:top-4" aria-label="This story so far" data-testid="story-so-far">
        <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">This story so far</h2>
        <ul className="mt-3 divide-y divide-line">
          <Row label="Acting as" value={role ? (member ? "Member" : "RECAP team") : undefined} />
          <Row label="Organisation" value={org?.name} />
          <Row label="Create" value={org && step >= 2 && outNames.length ? outNames.join(", ") : undefined} />
          <Row label="Language" value={org && step >= 2 ? storyLangObj?.name : undefined} />
          <Row label="Story" value={ideaObj?.name} />
          <Row label="Filming" value={capture ? `${CAPTURE_LABEL[capture]}${org ? `, ${lang === "en" ? "English" : org.language.name}` : ""}` : undefined} />
          <Row label="Answers" value={a && step >= Q ? `${QUESTIONS.filter((qq) => a[qq.key]).length} of ${QUESTIONS.length}${unconfirmed ? `, ${unconfirmed} suggested` : ""}` : undefined} />
        </ul>
        <div className="mt-4" data-testid="whats-missing">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-soft">What happens next</h3>
          {missing.length ? (
            <p className="mt-1"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-ochre" aria-hidden />Needs: {missing.slice(0, 3).join(", ")}{missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.</p>
          ) : (
            <p className="mt-1"><span className="mr-1 inline-block h-2 w-2 rounded-full bg-green-500" aria-hidden />Ready. Story Studio writes the brief and shot list; {member ? "RECAP's editor checks it before anyone films." : "you check it and send the filming link."}</p>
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
