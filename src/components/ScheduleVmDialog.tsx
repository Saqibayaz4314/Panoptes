"use client";

/**
 * ScheduleVmDialog — M8 auto-stop control for a single VM.
 *
 * Opens from the VMs table row actions. Creates a schedule via
 * POST /api/schedules, edits via PATCH /api/schedules/[id] (time,
 * timezone, enable/disable) and removes via DELETE. The schedule is a
 * daily wall-clock stop time evaluated in the chosen IANA timezone.
 */

import * as React from "react";
import { toast } from "sonner";
import { CalendarClock, Trash2 } from "lucide-react";

import {
  apiDelete,
  apiPatch,
  apiPostJSON,
  type ResourceItem,
  type ScheduleItem,
} from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

/** Curated common zones — the user's own zone is merged in at runtime. */
const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Madrid",
  "Europe/Warsaw",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Australia/Sydney",
  "Pacific/Auckland",
];

function zoneOptions(): string[] {
  const zones = [...COMMON_TIMEZONES];
  try {
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (local && !zones.includes(local)) {
      zones.splice(1, 0, local); // right after UTC
    }
  } catch {
    // no local zone available — curated list only
  }
  return zones;
}

/** Pretty offset label for a zone at the current instant, e.g. "UTC+05:30". */
function zoneOffsetLabel(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(new Date());
    return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

interface ScheduleVmDialogProps {
  resource: ResourceItem;
  /** Existing schedule for this resource, if any (drives edit vs. create). */
  schedule: ScheduleItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after any successful create / update / delete. */
  onSaved?: () => void;
}

export default function ScheduleVmDialog({
  resource,
  schedule,
  open,
  onOpenChange,
  onSaved,
}: ScheduleVmDialogProps) {
  const [time, setTime] = React.useState("18:00");
  const [timezone, setTimezone] = React.useState("UTC");
  const [enabled, setEnabled] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const zones = React.useMemo(zoneOptions, []);
  const isEdit = schedule !== null;

  // Re-seed the form every time the dialog opens (create vs. edit state).
  React.useEffect(() => {
    if (!open) {
      return;
    }
    setTime(schedule?.cronTime ?? "18:00");
    setTimezone(schedule?.timezone ?? "UTC");
    setEnabled(schedule ? schedule.enabled : true);
    setSaving(false);
    setDeleting(false);
  }, [open, schedule]);

  const handleSave = async () => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      toast.error("Pick a valid 24h time (HH:mm)");
      return;
    }
    setSaving(true);
    try {
      if (isEdit && schedule) {
        await apiPatch(`/api/schedules/${schedule.id}`, {
          cronTime: time,
          timezone,
          enabled,
        });
        toast.success(
          enabled ? `Auto-stop armed for ${time}` : "Auto-stop paused",
          { description: `${resource.name} · ${timezone}` }
        );
      } else {
        await apiPostJSON("/api/schedules", {
          resourceId: resource.id,
          cronTime: time,
          timezone,
        });
        toast.success(`Auto-stop armed for ${time}`, {
          description: `${resource.name} · ${timezone}`,
        });
      }
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error("Could not save schedule", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!schedule) {
      return;
    }
    setDeleting(true);
    try {
      await apiDelete(`/api/schedules/${schedule.id}`);
      toast.success("Auto-stop schedule removed", {
        description: resource.name,
      });
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error("Could not delete schedule", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-surface sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-foreground">
            <CalendarClock aria-hidden="true" className="h-4 w-4 text-accent-primary" />
            Auto-stop schedule
          </DialogTitle>
          <DialogDescription className="truncate">
            {resource.name}
            <span className="font-mono text-[11px]"> · {resource.externalId}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="schedule-time" className="text-xs text-muted-foreground">
                Stop time (daily)
              </Label>
              <Input
                id="schedule-time"
                type="time"
                value={time}
                onChange={(event) => setTime(event.target.value)}
                className="h-9 border-border bg-background font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Timezone</Label>
              <Select value={timezone} onValueChange={setTimezone}>
                <SelectTrigger aria-label="Schedule timezone" className="h-9 border-border bg-background text-xs">
                  <SelectValue placeholder="Timezone" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {zones.map((zone) => (
                    <SelectItem key={zone} value={zone} className="text-xs">
                      <span className="flex items-center gap-2">
                        <span className="max-w-[11rem] truncate">{zone}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {zoneOffsetLabel(zone)}
                        </span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {isEdit ? (
            <div className="flex items-center justify-between rounded-lg border border-border bg-surface-hover/40 px-3 py-2.5">
              <div>
                <p className="text-sm text-foreground">Enabled</p>
                <p className="text-[11px] text-muted-foreground">
                  Paused schedules are kept but never fire.
                </p>
              </div>
              <Switch
                aria-label="Enable auto-stop schedule"
                checked={enabled}
                onCheckedChange={setEnabled}
              />
            </div>
          ) : (
            <p className="rounded-lg border border-border bg-surface-hover/40 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
              The VM stops once per day when the clock strikes this time in the
              chosen timezone. Runs are recorded in the audit trail.
            </p>
          )}

          {schedule?.lastRunAt ? (
            <p className={cn("text-[11px] text-muted-foreground")}>
              Last auto-stop: {new Date(schedule.lastRunAt).toLocaleString()}
            </p>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:justify-between sm:space-x-0">
          {isEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving || deleting}
              onClick={() => void handleDelete()}
              className="text-accent-error hover:bg-accent-error/10 hover:text-accent-error"
            >
              {deleting ? "Removing…" : (
                <>
                  <Trash2 aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                  Remove schedule
                </>
              )}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || deleting}
              onClick={() => onOpenChange(false)}
              className="border-border"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving || deleting}
              onClick={() => void handleSave()}
            >
              {saving ? "Saving…" : isEdit ? "Save changes" : "Arm auto-stop"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
