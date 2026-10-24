import Link from "next/link";
import { Lock } from "lucide-react";

/** Placeholder for a dashboard card whose feature is not on the current plan. */
export default function LockedStatCard({ label, feature }: { label: string; feature: string }) {
  return (
    <Link
      href="/plans"
      className="group flex flex-col justify-between rounded-lg border border-dashed border-border bg-card p-4 transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
        <span>{label}</span>
        <Lock aria-hidden="true" className="h-3.5 w-3.5" />
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {feature} is part of <span className="font-medium text-foreground">Pro</span>.
      </p>
      <span className="mt-2 text-xs font-medium text-primary group-hover:underline">See plans →</span>
    </Link>
  );
}
