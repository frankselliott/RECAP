import { Fragment } from "react";

/** Tiny renderer for the package's own markdown files (headings, lists, emphasis). Text only: no HTML is ever injected. */
export function Markdown({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <div className="space-y-3 text-[15px] leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split("\n").filter(Boolean);
        if (!lines.length) return null;
        if (lines[0]!.startsWith("# ")) return <h3 key={i} className="text-xl font-bold tracking-tight">{inline(lines[0]!.slice(2))}{rest(lines.slice(1))}</h3>;
        if (lines[0]!.startsWith("## ")) return (
          <Fragment key={i}>
            <h4 className="pt-2 font-medium">{inline(lines[0]!.slice(3))}</h4>
            {lines.length > 1 && <Block lines={lines.slice(1)} />}
          </Fragment>
        );
        return <Block key={i} lines={lines} />;
      })}
    </div>
  );
}

function rest(lines: string[]) {
  return lines.length ? <span className="block text-base font-sans">{lines.map((l, i) => <span key={i} className="block">{inline(l)}</span>)}</span> : null;
}

function Block({ lines }: { lines: string[] }) {
  if (lines.every((l) => l.startsWith("- "))) return <ul className="list-disc space-y-1 pl-5">{lines.map((l, i) => <li key={i}>{inline(l.slice(2))}</li>)}</ul>;
  return <p>{lines.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l)}</Fragment>)}</p>;
}

function inline(s: string) {
  const parts = s.split(/(\*\*[^*]+\*\*|_[^_]+_)/g);
  return parts.map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p.length > 2 && p.startsWith("_") && p.endsWith("_") ? <em key={i} className="text-ink-soft">{p.slice(1, -1)}</em> : <Fragment key={i}>{p}</Fragment>));
}
