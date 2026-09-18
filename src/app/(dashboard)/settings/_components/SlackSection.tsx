"use client";

import * as React from "react";
import { Plus, Trash2, Play, Hash } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import SkeletonLoader from "@/components/SkeletonLoader";
import EmptyState from "@/components/EmptyState";
import { apiGet, apiPostJSON, apiDelete } from "@/lib/api";

interface SlackIntegrationItem {
  _id: string;
  webhookUrl: string;
  channelName?: string;
  active: boolean;
  createdAt: string;
}

export default function SlackSection({ canWrite }: { canWrite: boolean }) {
  const [integrations, setIntegrations] = React.useState<SlackIntegrationItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newUrl, setNewUrl] = React.useState("");
  const [newChannel, setNewChannel] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const res = await apiGet<{ integrations: SlackIntegrationItem[] }>("/api/slack");
      setIntegrations(res.integrations);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Slack integrations");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newUrl.trim()) return;
    setSaving(true);
    try {
      await apiPostJSON("/api/slack", { 
        webhookUrl: newUrl.trim(),
        channelName: newChannel.trim() || undefined
      });
      toast.success("Slack integration created");
      setCreateOpen(false);
      setNewUrl("");
      setNewChannel("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to connect to Slack");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Are you sure you want to disconnect this Slack integration?")) return;
    try {
      await apiDelete(`/api/slack/${id}`);
      toast.success("Slack integration disconnected");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete integration");
    }
  }

  async function handlePing(id: string) {
    try {
      await apiPostJSON(`/api/slack/${id}/test`, {});
      toast.success("Test alert sent to Slack!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to send test alert");
    }
  }

  if (loading) {
    return (
      <section className="rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-foreground">Slack Notifications</h2>
        <div className="mt-4">
          <SkeletonLoader variant="table" count={1} />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-foreground">Slack Notifications</h2>
        <div className="mt-4 text-sm text-accent-error">{error}</div>
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-border bg-surface p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Slack Notifications</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Receive rich alerts in Slack when critical security issues or anomalies are found.
          </p>
        </div>
        {canWrite && (
          <Button onClick={() => setCreateOpen(true)} className="bg-[#4A154B] text-white hover:bg-[#3E113F]">
            <Hash aria-hidden="true" className="mr-2 h-4 w-4" />
            Connect Slack
          </Button>
        )}
      </div>

      <div className="mt-6">
        {integrations?.length === 0 ? (
          <EmptyState
            icon={Hash}
            title="No Slack connections"
            description="Connect a Slack workspace using an Incoming Webhook URL to get alerts."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="pb-3 pl-2 font-medium">Channel / Workspace</th>
                  <th className="pb-3 pl-2 font-medium">Status</th>
                  <th className="pb-3 pr-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {integrations?.map((integration) => (
                  <tr key={integration._id} className="transition-colors hover:bg-surface-hover/50">
                    <td className="py-3 pl-2 font-medium text-foreground">
                      {integration.channelName || "Slack Channel"}
                    </td>
                    <td className="py-3 pl-2">
                      {integration.active ? (
                        <span className="inline-flex items-center rounded-full bg-accent-success/10 px-2 py-1 text-xs font-medium text-accent-success">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-muted/20 px-2 py-1 text-xs font-medium text-muted-foreground">
                          Disabled
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-2 text-right">
                      {canWrite && (
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handlePing(integration._id)}
                            className="h-8"
                          >
                            <Play aria-hidden="true" className="mr-1 h-3.5 w-3.5" />
                            Test
                          </Button>
                          <Button
                            variant="outline"
                            size="icon"
                            onClick={() => handleDelete(integration._id)}
                            className="h-8 w-8 border-accent-error/20 text-accent-error hover:bg-accent-error/10 hover:text-accent-error"
                            title="Disconnect Slack"
                          >
                            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form onSubmit={handleCreate}>
            <DialogHeader>
              <DialogTitle>Connect Slack Workspace</DialogTitle>
              <DialogDescription>
                Create an Incoming Webhook in your Slack App and paste the URL here.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div>
                <Label htmlFor="slack-url">Webhook URL</Label>
                <Input
                  id="slack-url"
                  type="url"
                  placeholder="https://example.invalid/slack"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  required
                  className="mt-1.5"
                  autoFocus
                />
              </div>
              <div>
                <Label htmlFor="slack-channel">Channel Name (Optional)</Label>
                <Input
                  id="slack-channel"
                  type="text"
                  placeholder="e.g. #security-alerts"
                  value={newChannel}
                  onChange={(e) => setNewChannel(e.target.value)}
                  className="mt-1.5"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !newUrl.trim()}>
                {saving ? "Saving..." : "Connect"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
