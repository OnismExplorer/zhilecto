import Link from "next/link";

/** Under the search box: the synonyms a search also looked for, so a hit without the typed words makes sense. */
export function SynonymHint({ synonyms }: { synonyms: string[] }) {
  if (!synonyms.length) return null;
  return (
    <p className="animate-fade -mt-3 mb-4 text-xs leading-relaxed text-ink-3">
      也搜索了同义词：<span className="text-ink-2">{synonyms.join("、")}</span>
      <Link href="/manage/settings#synonyms" className="ml-2 whitespace-nowrap text-pine underline-offset-2 hover:underline">
        管理同义词
      </Link>
    </p>
  );
}
