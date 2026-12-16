import { LineDiff } from "@/components/content/line-diff";
import type { Field } from "../fields";

/**
 * What differs between an earlier version and the current one, field by field: removed lines on
 * a red wash, added ones on green, and within an edited line the changed characters marked
 * stronger. Unchanged fields are only named.
 */
export function VersionDiff({ before, after }: { before: Field[]; after: Field[] }) {
  const now = new Map(after.map((f) => [f.key, f]));
  const changed = before.filter((f) => (now.get(f.key)?.text ?? "") !== f.text);
  const same = before.filter((f) => (now.get(f.key)?.text ?? "") === f.text && f.text.trim());
  if (!changed.length) return <p className="rounded-2xl border border-line bg-surface p-5 text-sm text-ink-3">这个版本的内容与当前版本相同。</p>;
  return (
    <div className="space-y-5">
      {changed.map((f) => (
        <section key={f.key} className="overflow-hidden rounded-2xl border border-line bg-surface">
          <h3 className="border-b border-line bg-paper-2/60 px-4 py-2 text-meta font-semibold tracking-wide text-ink-2">{f.label}</h3>
          <LineDiff before={f.text} after={now.get(f.key)?.text ?? ""} />
        </section>
      ))}
      {same.length > 0 && <p className="text-meta text-ink-3">没有变化：{same.map((f) => f.label).join("、")}</p>}
    </div>
  );
}
