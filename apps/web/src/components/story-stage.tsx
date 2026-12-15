/** Where a story is in its cycle, and the one thing to do next. Server component; no client code. */

export const STAGES = ["Brief", "Filming", "First cut", "Sign-off", "Package"] as const;
/** Index past the last stage: everything done. */
export const DONE = STAGES.length;

const STAGE_OF: Record<string, number> = {
  "brief-draft": 0,
  "brief-approved": 1,
  capturing: 1,
  "needs-material": 1,
  "first-cut-running": 2,
  failed: 2,
  "first-cut-ready": 2,
  "in-review": 2,
  "changes-requested": 2,
  "awaiting-association": 3,
  "awaiting-featured-org": 3,
  approved: 4,
  packaged: 5,
};

export const stageIndex = (status: string) => STAGE_OF[status] ?? 0;

/** Who the story is waiting on, in plain words. One story state drives this and the next action. */
export function waitingOn(status: string, p: { association: string; held?: boolean }): string {
  if (p.held) return "waiting on you";
  switch (status) {
    case "capturing":
    case "brief-approved":
      return status === "capturing" ? "waiting on the person filming" : "waiting on you";
    case "needs-material":
      return "waiting on the person filming";
    case "first-cut-running":
      return "being made";
    case "awaiting-association":
      return `waiting on ${p.association}`;
    case "awaiting-featured-org":
      return "waiting on the featured organisation";
    case "packaged":
      return "done";
    default:
      return "waiting on you";
  }
}

export function StageHeader({ status, association = "the association", held }: { status: string; association?: string; held?: boolean }) {
  const at = stageIndex(status);
  const who = waitingOn(status, { association, ...(held ? { held } : {}) });
  return (
    <nav aria-label="Story stage" data-testid="stage-header">
      <ol className="flex flex-wrap text-xs font-semibold uppercase tracking-[0.08em]">
        {STAGES.map((s, i) => (
          <li key={s} className={`px-3 py-2 ${i === at ? "bg-green-500 pr-5 text-ink [clip-path:polygon(0_0,100%_0,calc(100%-10px)_100%,0_100%)]" : "text-ink-soft"}`}>
            {i < at && <span aria-hidden="true">✓ </span>}
            <span aria-current={i === at ? "step" : undefined}>{s}</span>
            {i === at && <span className="ml-1 font-mono normal-case tracking-normal" data-testid="waiting-on">· {who}</span>}
          </li>
        ))}
      </ol>
      <div className="h-0.5 w-full bg-line" aria-hidden="true">
        <div className="h-0.5 bg-green-500" style={{ width: `${Math.round((Math.min(at + 1, STAGES.length) / STAGES.length) * 100)}%` }} />
      </div>
    </nav>
  );
}

export interface NextStep { label: string; detail?: string; href?: string; button?: string }

/** The main button for the story page. `nextAction` is the stored sentence; the target follows the status. */
export function nextStep(p: { id: string; status: string; nextAction: string | null; hasCut: boolean; missing: string[]; held?: boolean; ownFootage?: boolean }): NextStep {
  const label = p.nextAction?.trim() || "Open the story";
  // A held cut is its own state: never say the cut can start while it is on hold.
  if (p.held && p.status === "needs-material") {
    return { label: "Check the interview: it doesn't seem to match the story", detail: "The first cut is on hold until you look at it. Upload the right interview, or make the cut anyway if it is right.", href: "#fit-hold", button: "Check the interview" };
  }
  const review = { href: `/stories/${p.id}/review`, button: "Open the review" };
  switch (p.status) {
    case "brief-draft":
      if (p.ownFootage) return { label, detail: "Check the brief below (it becomes the checklist the cut is measured against), then upload. Nothing is sent to anyone.", href: "#share", button: "Upload your footage" };
      return { label, detail: "Check the brief below. Then upload footage you already have, or approve it and send a link to whoever is filming.", href: "#brief", button: "Go to the brief" };
    case "brief-approved":
      return p.ownFootage
        ? { label, detail: "Upload the interview and any other clips. Nothing is sent to anyone.", href: "#share", button: "Upload your footage" }
        : { label, detail: "Send a link to whoever is filming, or upload footage you already have.", href: "#share", button: "Get the footage" };
    case "capturing":
    case "needs-material":
      return { label, detail: p.missing.length ? `Still missing: ${p.missing.join(", ")}.` : "All essential shots are in. The first cut can start.", href: "#material", button: "See the material" };
    case "first-cut-running":
      return { label, detail: "This usually takes two or three minutes. This page updates when it is ready." };
    case "failed":
      return { label, detail: "The footage is safe. Try the first cut again from the banner below." };
    case "approved":
    case "packaged":
      return { label, ...review, button: p.status === "packaged" ? "Download the package" : "Make the package" };
    case "awaiting-association":
    case "awaiting-featured-org":
      return { label, detail: "The association has the film. You'll see their sign-off here.", ...review, button: "See sign-off" };
    default:
      return p.hasCut ? { label, ...review, button: "Watch and review" } : { label };
  }
}
