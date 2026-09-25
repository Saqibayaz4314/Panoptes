"use client";

import * as React from "react";
import { Plus, Trash2, Webhook as WebhookIcon, Play } from "lucide-react";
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

interface WebhookItem {
  _id: string;
  url: string;
  events: string[];
  active: boolean;
  createdAt: string;
}

export default function WebhooksSection({ canWrite }: { canWrite: boolean }) {
  const [webhooks, setWebhooks] = React.useState<WebhookItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [newUrl, setNewUrl] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const res = await apiGet<{ webhooks: WebhookItem[] }>("/api/webhooks");
      setWebhooks(res.webhooks);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load webhooks");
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
      await apiPostJSON("/api/webhooks", { url: newUrl.trim() });
      toast.success("Webhook created successfully");
      setCreateOpen(false);
      setNewUrl("");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create webhook");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Are you sure you want to delete this webhook?")) return;
    try {
      await apiDelete(`/api/webhooks/${id}`);
      toast.success("Webhook deleted");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete webhook");
    }
  }

  async function handlePing(id: string) {
    try {
      await apiPostJSON(`/api/webhooks/${id}/ping`, {});
      toast.success("Test payload delivered successfully");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Ping failed");
    }
  }

  if (loading) {
    return (
      <section className="rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-foreground">Webhooks</h2>
        <div className="mt-4">
          <SkeletonLoader variant="table" count={2} />
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rounded-lg border border-border bg-surface p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-foreground">Webhooks</h2>
        <div className="mt-4 text-sm text-accent-error">{error}</div>
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-border bg-surface p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Webhooks</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Receive real-time POST requests when audit events occur in your account.
          </p>
        </div>
        {canWrite && (
          <Button onClick={() => setCreateOpen(true)} className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover">
            <Plus aria-hidden="true" className="mr-2 h-4 w-4" />
            Add webhook
          </Button>
        )}
      </div>

      <div className="mt-6">
        {webhooks?.length === 0 ? (
          <EmptyState
            icon={WebhookIcon}
            title="No webhooks configured"
            description="Add a webhook to start receiving event notifications."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="pb-3 pl-2 font-medium">Payload URL</th>
                  <th className="pb-3 pr-2 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {webhooks?.map((webhook) => (
                  <tr key={webhook._id} className="transition-colors hover:bg-surface-hover/50">
                    <td className="py-3 pl-2 font-mono text-xs text-foreground">
                      {webhook.url}
                    </td>
                    <td className="py-3 pr-2 text-right">
                      {canWrite && (
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handlePing(webhook._id)}
                            className="h-8"
                          >
                            <Play aria-hidden="true" className="mr-1 h-3.5 w-3.5" />
                            Ping
                          </Button>
                          <Button
                            variant="outline"
                            size="icon"
                            onClick={() => handleDelete(webhook._id)}
                            className="h-8 w-8 border-accent-error/20 text-accent-error hover:bg-accent-error/10 hover:text-accent-error"
                            title="Delete webhook"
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
              <DialogTitle>Add Webhook</DialogTitle>
              <DialogDescription>
                We&apos;ll send a POST request to this URL whenever an event occurs.
              </DialogDescription>
            </DialogHeader>
            <div className="py-4">
              <Label htmlFor="webhook-url">Payload URL</Label>
              <Input
                id="webhook-url"
                type="url"
                placeholder="https://example.com/webhook"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                required
                className="mt-1.5"
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || !newUrl.trim()}>
                {saving ? "Saving..." : "Add webhook"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
