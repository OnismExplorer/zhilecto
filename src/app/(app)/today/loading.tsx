import { RouteLoading } from "@/components/shell/skeletons";

/** Today while it loads: its own shape (greeting, goal, the start panel and the rail), shimmering. */
export default function Loading() {
  return (
    <RouteLoading>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6 lg:mb-10">
        <div>
          <div className="zl-skeleton h-4 w-32 rounded-lg" />
          <div className="zl-skeleton mt-3 h-9 w-60 rounded-xl" />
          <div className="zl-skeleton mt-4 h-10 w-48 rounded-2xl" />
        </div>
        <div className="zl-skeleton h-24 w-full rounded-2xl sm:w-56" />
      </div>
      <div className="grid gap-x-8 gap-y-10 @5xl/page:grid-cols-[minmax(0,1fr)_20rem] @7xl/page:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="overflow-hidden rounded-card border border-line bg-surface">
          <div className="grid grid-cols-3 gap-px bg-line">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-3 bg-surface px-4 py-5 sm:px-7 sm:py-6">
                <div className="zl-skeleton h-3 w-16 rounded-md" />
                <div className="zl-skeleton h-8 w-12 rounded-lg" />
              </div>
            ))}
          </div>
          <div className="space-y-4 p-5 sm:p-7">
            <div className="zl-skeleton h-10 w-56 rounded-xl" />
            <div className="zl-skeleton h-14 w-72 max-w-full rounded-xl" />
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="zl-skeleton h-9 w-20 rounded-full" />
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-3">
          <div className="zl-skeleton h-36 rounded-2xl" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="zl-skeleton h-16 rounded-2xl" style={{ opacity: 1 - i * 0.2 }} />
          ))}
        </div>
      </div>
    </RouteLoading>
  );
}
