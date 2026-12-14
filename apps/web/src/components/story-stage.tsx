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

export function StageHeader({ status }: { status: string }) {
  const at = stageIndex(status);
  return (
    <nav aria-label="Story stage" data-testid="stage-header">
      <ol className="flex flex-wrap gap-x-1 gap-y-2 text-xs">
        {STAGES.map((s, i) => (
          <li key={s} className={`flex items-center gap-1 ${i === at ? "font-semibold text-ink" : i < at ? "text-ok" : "text-ink-soft"}`}>
            <span aria-current={i === at ? "step" : undefined} className={`rounded-full px-2 py-0.5 ${i === at ? "bg-ink text-white" : i < at ? "bg-ok-soft" : "bg-line"}`}>
              {i < at ? "✓ " : ""}
              {s}
            </span>
            {i < STAGES.length - 1 && <span aria-hidden="true" className="text-ink-soft">→</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export interface NextStep { label: string; detail?: string; href?: string; button?: string }

/** The main button for the story page. `nextAction` is the stored sentence; the target follows the status. */
export function nextStep(p: { id: string; status: string; nextAction: string | null; hasCut: boolean; missing: string[] }): NextStep {
  const label = p.nextAction?.trim() || "Open the story";
  const review = { href: `/stories/${p.id}/review`, button: "Open the review" };
  switch (p.status) {
    case "brief-draft":
      return { label, detail: "Check the brief below, then approve it so it can be shared.", href: "#brief", button: "Go to the brief" };
    case "brief-approved":
      return { label, detail: "Send the assignment to whoever is filming: a message, WhatsApp, email or a QR code.", href: "#share", button: "Send it" };
    case "capturing":
    case "needs-material":
      return { label, detail: p.missing.length ? `Still missing: ${p.missing.join(", ")}.` : "All essential shots are in. The first cut can start.", href: "#material", button: "See the material" };
    case "first-cut-running":
      return { label, detail: "This usually takes a few minutes. Refresh the page to check." };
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
