"use client";

/**
 * /vms — unified VM/instance list with live start/stop/restart actions.
 * Viewers get a read-only table (action buttons hidden).
 *
 * M8: also fetches the user's auto-stop schedules and passes a
 * resourceId → schedule map to the table (row indicators + edit dialog).
 */

import * as React from "react";
import { Suspense } from "react";
import { Server } from "lucide-react";

import {
  apiGet,
  getSessionRole,
  type ScheduleItem,
  type ScheduleListResponse,
} from "@/lib/api";
import { canWrite as roleCanWrite, isReadOnly, isRole, type RoleState } from "@/lib/roles";
import ResourceTable from "@/components/ResourceTable";
import SkeletonLoader from "@/components/SkeletonLoader";

interface VmsTableProps {
  canWrite: boolean;
  schedules: Record<string, ScheduleItem | undefined>;
  onSchedulesChanged: () => void;
}

function VmsTable({ canWrite, schedules, onSchedulesChanged }: VmsTableProps) {
  return (
    <Suspense fallback={<SkeletonLoader variant="table" count={8} />}>
      <ResourceTable
        type="vm"
        canWrite={canWrite}
        schedules={schedules}
        showScheduleAction={canWrite}
        onSchedulesChanged={onSchedulesChanged}
      />
    </Suspense>
  );
}

export default function VmsPage() {
  const [role, setRole] = React.useState<RoleState>("loading");
  const [schedules, setSchedules] = React.useState<
    Record<string, ScheduleItem | undefined>
  >({});

  React.useEffect(() => {
    let cancelled = false;
    getSessionRole().then((resolved) => {
      if (!cancelled) setRole(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load auto-stop schedules once the session role is known (indicators are
  // shown to everyone; only admins get the edit controls).
  const refreshSchedules = React.useCallback(async () => {
    try {
      const res = await apiGet<ScheduleListResponse>("/api/schedules");
      const map: Record<string, ScheduleItem | undefined> = {};
      for (const item of res.schedules) {
        map[item.resourceId] = item;
      }
      setSchedules(map);
    } catch {
      // Non-fatal — the table still renders, just without indicators.
    }
  }, []);

  React.useEffect(() => {
    if (isRole(role)) {
      void refreshSchedules();
    }
  }, [role, refreshSchedules]);

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2.5 font-display text-2xl font-semibold tracking-tight text-foreground">
            <Server aria-hidden="true" className="h-5 w-5 text-accent-primary" />
            Virtual Machines
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            EC2, Compute Engine and Azure VMs in one list — actions run live
            against the provider.
          </p>
        </div>
        {isReadOnly(role) ? (
          <p className="rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted-foreground">
            Read-only access
          </p>
        ) : null}
      </div>

      {role === "loading" ? (
        <SkeletonLoader variant="table" count={8} />
      ) : (
        <VmsTable
          canWrite={roleCanWrite(role)}
          schedules={schedules}
          onSchedulesChanged={() => void refreshSchedules()}
        />
      )}
    </div>
  );
}
