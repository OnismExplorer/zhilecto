import { RouteLoading } from "@/components/shell/skeletons";

/** Route loading state: the page's shape in shimmering placeholders (server component). */
export default function Loading() {
  return (
    <RouteLoading>
      <div className="zl-skeleton mb-3 h-4 w-28 rounded-lg" />
      <div className="zl-skeleton mb-8 h-8 w-56 rounded-xl" />
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 rounded-2xl border border-line bg-surface p-4" style={{ opacity: 1 - i * 0.15 }}>
            <div className="zl-skeleton size-10 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="zl-skeleton h-3.5 rounded-md" style={{ width: `${78 - i * 9}%` }} />
              <div className="zl-skeleton h-3 w-1/3 rounded-md" />
            </div>
          </div>
        ))}
      </div>
    </RouteLoading>
  );
}
