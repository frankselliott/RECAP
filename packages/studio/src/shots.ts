/**
 * Reusable visual shot library. Each entry is a purpose-created reference:
 * a simple original framing diagram (SVG) plus concise filming guidance.
 * Briefs SELECT and ADAPT these entries; nothing is generated per story.
 */

export type ShotTypeId =
  | "wide-establishing"
  | "medium-interview"
  | "close-interview"
  | "activity"
  | "detail"
  | "infrastructure"
  | "context"
  | "natural-sound"
  | "document-graphic";

export interface ShotType {
  id: ShotTypeId;
  title: string;
  whatToFilm: string;
  durationSec: { min: number; ideal: number };
  framing: string;
  audio: string;
  tips: [string] | [string, string];
  whyUseful: string;
  alternatives: string[];
  /** Advanced detail, shown behind an optional expansion. */
  technical: string;
  /** Original framing diagram (inline SVG, 16:10 viewBox). */
  diagram: string;
}

// ---- diagram primitives (all original, flat, no imagery) -----------------
const W = 160;
const H = 100;
const frame = (inner: string, label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="3" fill="#F4F1EA" stroke="#1F2A2E" stroke-width="2"/>${inner}<g stroke="#1F2A2E" stroke-opacity=".18" stroke-width="1"><line x1="${W / 3}" y1="2" x2="${W / 3}" y2="${H - 2}"/><line x1="${(2 * W) / 3}" y1="2" x2="${(2 * W) / 3}" y2="${H - 2}"/><line x1="2" y1="${H / 3}" x2="${W - 2}" y2="${H / 3}"/><line x1="2" y1="${(2 * H) / 3}" x2="${W - 2}" y2="${(2 * H) / 3}"/></g></svg>`;
const person = (cx: number, top: number, scale: number) => {
  const r = 9 * scale;
  return `<g fill="#1F2A2E"><circle cx="${cx}" cy="${top + r}" r="${r}"/><path d="M${cx - 22 * scale} ${top + 2 * r + 30 * scale} q0 -${24 * scale} ${22 * scale} -${26 * scale} q${22 * scale} ${2 * scale} ${22 * scale} ${26 * scale} z"/></g>`;
};
const building = `<g fill="#1F2A2E" fill-opacity=".85"><rect x="34" y="48" width="70" height="36"/><polygon points="30,48 69,30 108,48"/><rect x="112" y="58" width="22" height="26"/></g><g fill="#D9A441"><rect x="40" y="38" width="26" height="6" transform="rotate(-12 53 41)"/><rect x="70" y="32" width="26" height="6" transform="rotate(-12 83 35)"/></g><line x1="4" y1="84" x2="156" y2="84" stroke="#1F2A2E" stroke-width="2"/>`;

export const SHOT_LIBRARY: Record<ShotTypeId, ShotType> = {
  "wide-establishing": {
    id: "wide-establishing",
    title: "Wide shot of the place",
    whatToFilm: "The whole building, site or street, so viewers know where the story happens.",
    durationSec: { min: 8, ideal: 15 },
    framing: "Landscape. Include the ground and some sky. Hold still.",
    audio: "Keep the natural sound; don't talk over it.",
    tips: ["Stand back further than feels natural.", "Rest the phone on something solid, or hold it with both elbows tucked in."],
    whyUseful: "Opens the film and gives the audience a sense of place before anyone speaks.",
    alternatives: ["A wide view from a window or doorway", "A still photo of the site, if filming is not possible"],
    technical: "Lock exposure on the brightest area you need to see (tap and hold on most phones). Avoid zoom; walk closer instead.",
    diagram: frame(building, "Wide shot framing: whole building with ground and sky"),
  },
  "medium-interview": {
    id: "medium-interview",
    title: "Interview (waist up)",
    whatToFilm: "The main speaker answering the questions, from the waist up.",
    durationSec: { min: 60, ideal: 300 },
    framing: "Eyes about a third from the top. Speaker looks just beside the camera, at the interviewer.",
    audio: "Microphone close to the speaker; quiet room; switch off fans if you can.",
    tips: ["Do a 10-second test and play it back with headphones.", "Ask them to answer in full sentences, e.g. 'We installed…' not 'Yes'."],
    whyUseful: "The speaker's own voice carries the story. Everything else supports what they say.",
    alternatives: ["A remote interview recording (Zoom, Teams, WhatsApp video)", "An existing interview, if it answers the same questions"],
    technical: "Record at 1080p or higher, 25 or 30 fps. Light from the side or front, never a bright window behind the speaker.",
    diagram: frame(person(64, 18, 1.4), "Interview framing: speaker from the waist up, eyes on the upper third line"),
  },
  "close-interview": {
    id: "close-interview",
    title: "Interview close-up",
    whatToFilm: "A tighter shot of the speaker's face, for the most important answers.",
    durationSec: { min: 20, ideal: 60 },
    framing: "Head and shoulders. Leave a little space above the head.",
    audio: "Same microphone position as the main interview.",
    tips: ["Only needed if a second camera is available, or for a repeated key answer."],
    whyUseful: "Adds emphasis at important moments without cutting away from the speaker.",
    alternatives: ["Skip it: the waist-up interview is enough"],
    technical: "If using one camera, change framing between questions, not during an answer.",
    diagram: frame(person(80, 14, 2.4), "Close-up framing: head and shoulders"),
  },
  activity: {
    id: "activity",
    title: "People at work",
    whatToFilm: "The speaker or staff doing the work the story is about.",
    durationSec: { min: 10, ideal: 20 },
    framing: "Several short shots: wide, then closer. Let the action finish before you stop.",
    audio: "Keep natural sound.",
    tips: ["Ask people to carry on as normal rather than perform for the camera.", "Film each action for at least 10 seconds."],
    whyUseful: "Shows what the speaker is describing, so the film is not just a talking head.",
    alternatives: ["Footage the business already has of its operations"],
    technical: "Avoid filming faces of people who have not agreed to appear. Hands and equipment work well.",
    diagram: frame(`${person(52, 30, 1)}<rect x="74" y="58" width="58" height="10" fill="#D9A441"/><rect x="80" y="68" width="6" height="16" fill="#1F2A2E"/><rect x="122" y="68" width="6" height="16" fill="#1F2A2E"/>`, "Activity framing: a person working at a bench"),
  },
  detail: {
    id: "detail",
    title: "Close detail",
    whatToFilm: "A close view of one important thing: a meter, a label, hands on a control.",
    durationSec: { min: 5, ideal: 10 },
    framing: "Fill the frame with the object. Hold very still.",
    audio: "Not important.",
    tips: ["Move closer rather than zooming.", "Tap the screen to focus on the detail."],
    whyUseful: "Gives the editor short, precise shots to place over specific words.",
    alternatives: ["A clear photo of the same detail"],
    technical: "Most phones need at least 10 cm distance to focus.",
    diagram: frame(`<circle cx="80" cy="50" r="30" fill="none" stroke="#1F2A2E" stroke-width="4"/><line x1="80" y1="50" x2="98" y2="34" stroke="#D9A441" stroke-width="4"/><circle cx="80" cy="50" r="4" fill="#1F2A2E"/>`, "Detail framing: a meter dial filling the frame"),
  },
  infrastructure: {
    id: "infrastructure",
    title: "The equipment or installation",
    whatToFilm: "The solar panels, battery, inverter or site being discussed, filmed from a safe place.",
    durationSec: { min: 10, ideal: 20 },
    framing: "One wide and one closer view.",
    audio: "Keep natural sound.",
    tips: ["Never climb onto a roof or enter a restricted area to get this shot.", "A view from the ground or a window is fine."],
    whyUseful: "Lets the audience see the project the speaker is talking about.",
    alternatives: ["Photos from the installer", "Drone footage only if already available and approved"],
    technical: "Check you have permission to film the equipment and that no sensitive labels or serial numbers are visible.",
    diagram: frame(`<g fill="#1F2A2E"><polygon points="20,80 50,40 140,40 110,80"/></g><g stroke="#F4F1EA" stroke-width="2"><line x1="35" y1="60" x2="125" y2="60"/><line x1="65" y1="40" x2="50" y2="80"/><line x1="95" y1="40" x2="80" y2="80"/><line x1="125" y1="40" x2="110" y2="80"/></g>`, "Infrastructure framing: a solar array seen at an angle"),
  },
  context: {
    id: "context",
    title: "Surroundings",
    whatToFilm: "The street, market, customers or community around the business.",
    durationSec: { min: 8, ideal: 15 },
    framing: "Steady, wide or medium. Avoid identifiable faces unless people have agreed.",
    audio: "Keep natural sound.",
    tips: ["Film from a fixed position and let people move through the frame."],
    whyUseful: "Shows who is affected and why the story matters locally.",
    alternatives: ["Approved archive footage of the area"],
    technical: "Public filming rules differ by country; follow local guidance.",
    diagram: frame(`<line x1="4" y1="80" x2="156" y2="80" stroke="#1F2A2E" stroke-width="2"/>${person(40, 44, 0.8)}${person(120, 48, 0.7)}<rect x="66" y="36" width="30" height="44" fill="#1F2A2E" fill-opacity=".6"/>`, "Context framing: people passing a building"),
  },
  "natural-sound": {
    id: "natural-sound",
    title: "Natural sound",
    whatToFilm: "Ten seconds of the real sound of the place: machines, a generator, the market.",
    durationSec: { min: 10, ideal: 15 },
    framing: "Point the camera at the source of the sound.",
    audio: "This shot is for the sound. Nobody should talk.",
    tips: ["Tell people nearby you are recording sound for a few seconds."],
    whyUseful: "Gives the film a real atmosphere and smooth transitions without music.",
    alternatives: ["Any shot above that already has clean natural sound"],
    technical: "Turn off any phone sound enhancement or noise reduction if the setting exists.",
    diagram: frame(`<rect x="50" y="40" width="40" height="30" fill="#1F2A2E"/><g fill="none" stroke="#D9A441" stroke-width="3"><path d="M98 45 q8 10 0 20"/><path d="M106 38 q14 17 0 34"/><path d="M114 31 q20 24 0 48"/></g>`, "Natural sound: a machine with sound waves"),
  },
  "document-graphic": {
    id: "document-graphic",
    title: "Approved document or figure",
    whatToFilm: "A document, chart or figure the association is allowed to show, e.g. a published tariff table.",
    durationSec: { min: 5, ideal: 8 },
    framing: "Flat, straight on, filling the frame. Or upload the file itself.",
    audio: "Not important.",
    tips: ["Only documents you have permission to publish.", "Cover private details such as account numbers."],
    whyUseful: "Provides evidence for a figure the speaker mentions.",
    alternatives: ["Upload the PDF or image directly instead of filming it"],
    technical: "Documents are checked by the editor before use; nothing is shown just because it was uploaded.",
    diagram: frame(`<rect x="52" y="14" width="56" height="72" fill="#FFFFFF" stroke="#1F2A2E" stroke-width="2"/><g stroke="#1F2A2E" stroke-width="2"><line x1="60" y1="26" x2="100" y2="26"/><line x1="60" y1="34" x2="94" y2="34"/><line x1="60" y1="42" x2="100" y2="42"/></g><g fill="#D9A441"><rect x="62" y="60" width="8" height="18"/><rect x="76" y="54" width="8" height="24"/><rect x="90" y="64" width="8" height="14"/></g>`, "Document framing: a page with a small chart, straight on"),
  },
};

export const SHOT_TYPES = Object.keys(SHOT_LIBRARY) as ShotTypeId[];
