import { highlightParts, type MatchSnippet } from "@/lib/search";

/** Marks search keywords inside a plain-text snippet. */
export function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (!terms.length) return <>{text}</>;
  return (
    <>
      {highlightParts(text, terms).map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded-sm bg-jade-soft px-0.5 text-inherit">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

/** A search hit from a part of the item the list does not show, labelled with where it is. */
export function MatchLine({ match, terms, className = "" }: { match: MatchSnippet; terms: string[]; className?: string }) {
  return (
    <span className={`line-clamp-2 text-sm leading-relaxed text-ink-3 ${className}`}>
      <span className="mr-1.5 inline-block whitespace-nowrap rounded-md border border-line px-1 py-px text-2xs font-medium text-ink-2">{match.label}</span>
      <Highlight text={match.text} terms={terms} />
    </span>
  );
}
