import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";

interface SkeletonLoaderProps {
  /** "row" = list rows, "card" = stat cards, "table" = data table. */
  variant?: "row" | "card" | "table";
  /** Number of rows / cards to render. */
  count?: number;
  className?: string;
}

function SkeletonRows({ count }: { count: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Loading">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="flex items-center gap-3">
          <Skeleton className="h-9 w-9 shrink-0 rounded-md" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
      <span className="sr-only">Loading content…</span>
    </div>
  );
}

function SkeletonCards({ count }: { count: number }) {
  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      role="status"
      aria-label="Loading"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="rounded-lg border border-border bg-surface p-4"
        >
          <div className="flex items-start justify-between">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-8 w-8 rounded-md" />
          </div>
          <Skeleton className="mt-3 h-7 w-24" />
          <Skeleton className="mt-3 h-3 w-16" />
        </div>
      ))}
      <span className="sr-only">Loading content…</span>
    </div>
  );
}

function SkeletonTable({ count }: { count: number }) {
  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-surface"
      role="status"
      aria-label="Loading"
    >
      {/* header row */}
      <div className="flex items-center gap-4 border-b border-border bg-surface-hover/50 px-4 py-3">
        {["w-1/5", "w-[12%]", "w-[12%]", "w-1/6", "w-1/6"].map((width, index) => (
          <Skeleton key={index} className={cn("h-3", width)} />
        ))}
      </div>
      {/* body rows */}
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="flex items-center gap-4 border-b border-border px-4 py-3.5 last:border-b-0"
        >
          <Skeleton className="h-4 w-1/5" />
          <Skeleton className="h-5 w-[12%] rounded-full" />
          <Skeleton className="h-5 w-[12%] rounded-full" />
          <Skeleton className="h-4 w-1/6" />
          <Skeleton className="h-8 w-1/6 rounded-md" />
        </div>
      ))}
      <span className="sr-only">Loading content…</span>
    </div>
  );
}

/**
 * Skeleton loading states — spec §3.3 (6): skeletons, never spinners,
 * since cloud API calls can take a few seconds.
 */
export default function SkeletonLoader({
  variant = "row",
  count = 5,
  className,
}: SkeletonLoaderProps) {
  return (
    <div className={className}>
      {variant === "card" ? (
        <SkeletonCards count={count} />
      ) : variant === "table" ? (
        <SkeletonTable count={count} />
      ) : (
        <SkeletonRows count={count} />
      )}
    </div>
  );
}
