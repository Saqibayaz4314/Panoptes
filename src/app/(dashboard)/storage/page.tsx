"use client";

/**
 * /storage — unified bucket/container list (S3, GCS, Azure Blob).
 * Sizes are shown human-readable (GB/TB). Read-only view.
 */

import { Suspense } from "react";
import { HardDrive } from "lucide-react";

import ResourceTable from "@/components/ResourceTable";
import SkeletonLoader from "@/components/SkeletonLoader";

export default function StoragePage() {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <HardDrive aria-hidden="true" className="h-5 w-5 text-accent-cost" />
            Storage
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            S3 buckets, GCS buckets and Azure Blob containers — unified, with
            cached size estimates.
          </p>
        </div>
      </div>

      <Suspense fallback={<SkeletonLoader variant="table" count={8} />}>
        <ResourceTable type="storage" canWrite={false} />
      </Suspense>
    </div>
  );
}
