"use client";

import * as React from "react";
import { ClipboardList, RefreshCw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { apiGet, apiPatch, apiPost, ApiClientError, getTwoFactorStatus } from "@/lib/api";
import type { ActionRequestWire, actionPermissions } from "@/lib/approval/engine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type RequestItem = ActionRequestWire & { permissions: ReturnType<typeof actionPermissions> };
type Decision = "approved" | "rejected" | "execute";
const STATUSES = ["all", "pending", "approved", "executing", "completed", "failed", "rejected"] as const;
const label = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

export default function ActionRequestsPage() {
  const [items, setItems] = React.useState<RequestItem[]>([]);
  const [status, setStatus] = React.useState<string>("all");
  const [page, setPage] = React.useState(1);
  const [pages, setPages] = React.useState(1);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [selection, setSelection] = React.useState<{ item: RequestItem; decision: Decision } | null>(null);
  const [note, setNote] = React.useState("");
  const [requiresCode, setRequiresCode] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [dialogError, setDialogError] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<{ id: string; data: unknown } | null>(null);
  const sequence = React.useRef(0);

  const load = React.useCallback(async () => {
    const request = ++sequence.current;
    try {
      const data = await apiGet<{ actionRequests: RequestItem[]; total: number; totalPages: number }>(
        `/api/action-requests?page=${page}&limit=25${status === "all" ? "" : `&status=${status}`}`
      );
      if (request !== sequence.current) return;
      setItems(data.actionRequests); setPages(data.totalPages); setTotal(data.total); setError(null);
    } catch (err) {
      if (request === sequence.current) setError(err instanceof Error ? err.message : "Could not load requests");
    } finally { if (request === sequence.current) setLoading(false); }
  }, [page, status]);

  const invalidateLoad = React.useCallback(() => { sequence.current++; }, []);
  React.useEffect(() => { setLoading(true); void load(); return invalidateLoad; }, [load, invalidateLoad]);
  React.useEffect(() => {
    if (!items.some(item => ["pending", "approved", "executing"].includes(item.status))) return;
    const timer = setInterval(() => { void load(); }, 30_000);
    return () => clearInterval(timer);
  }, [items, load]);

  async function openDecision(item: RequestItem, decision: Decision) {
    setBusy(true);
    try {
      const security = decision === "execute" ? await getTwoFactorStatus() : { enabled: false };
      if (!security) throw new Error("Account security could not be checked. Refresh and try again.");
      const enabled = security.enabled;
      setRequiresCode(enabled); setCode(""); setNote(""); setDialogError(null); setSelection({ item, decision });
    } catch (err) { toast.error(err instanceof Error ? err.message : "Could not check account security"); }
    finally { setBusy(false); }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!selection || busy) return;
    setBusy(true); setDialogError(null);
    try {
      const { item, decision } = selection;
      if (decision === "execute") {
        await apiPost(`/api/action-requests/${item.id}/execute`, requiresCode ? code : undefined);
        toast.success("Provider acknowledged the action. Sync inventory to confirm the resulting state.");
      } else {
        await apiPatch(`/api/action-requests/${item.id}`, { status: decision, reviewNote: note });
        toast.success(decision === "approved" ? "Request approved. Execution is a separate step." : "Request rejected or withdrawn.");
      }
      setSelection(null);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "TWO_FACTOR_REQUIRED") setRequiresCode(true);
      setCode("");
      setDialogError(err instanceof Error ? err.message : "Request failed. Refresh status before trying another action.");
    } finally { await load(); setBusy(false); }
  }

  async function showPreview(item: RequestItem) {
    setBusy(true);
    try { setPreview({ id: item.id, data: await apiPost(`/api/action-requests/${item.id}/dry-run`) }); }
    catch (err) { toast.error(err instanceof Error ? err.message : "Preview unavailable"); }
    finally { setBusy(false); }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold text-foreground">Action Requests</h1>
        <p className="mt-1 text-sm text-muted-foreground">Review the target and expected effect, obtain independent approval, then execute.</p></div>
      <Button variant="outline" disabled={loading || busy} onClick={() => { setLoading(true); void load(); }}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>
    <div className="flex gap-3 rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
      <ShieldAlert className="h-5 w-5 shrink-0" /><p>An owner or admin must approve another user’s request. You cannot approve your own. Direct controls and saved schedules have their own permissions; this queue governs actions submitted here.</p>
    </div>
    <div role="group" aria-label="Request status" className="flex max-w-full flex-wrap gap-1 rounded-lg border border-border bg-card p-1">
      {STATUSES.map(tab => <button key={tab} disabled={busy} onClick={() => { setStatus(tab); setPage(1); }} aria-pressed={status === tab}
        className={cn("rounded-md px-3 py-2 text-xs font-medium", status === tab ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>{label(tab)}</button>)}
    </div>
    {error && <p role="alert" className="rounded-lg border border-error-border bg-error-muted p-4 text-sm text-error">{error}</p>}
    {loading ? <p role="status" className="p-8 text-center text-muted-foreground">Loading requests…</p> : !items.length ?
      <div className="rounded-lg border border-border bg-card p-10 text-center text-muted-foreground"><ClipboardList className="mx-auto mb-3 h-8 w-8" /><p>No {status === "all" ? "" : status} requests.</p><p className="mt-2 text-sm">Create a request from a recommendation, the CLI, or the deployment API.</p></div> :
      <div className="space-y-3">{items.map(item => <article key={item.id} className="min-w-0 space-y-3 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-foreground">{label(item.actionType)}</h2>
          <span className="rounded border border-border px-2 py-0.5 text-xs text-muted-foreground">{label(item.status)}</span>
          <span className={cn("rounded px-2 py-0.5 text-xs", item.risk === "high" ? "bg-error-muted text-error" : "bg-warning-muted text-warning")}>{label(item.risk)} risk</span></div>
        <p className="break-words text-sm text-foreground">{item.resourceName || item.resourceExternalId || "Deployment"} · {item.provider}{item.region ? ` · ${item.region}` : ""}</p>
        <p className="text-sm text-muted-foreground">{item.expectedEffect}</p>
        <p className="break-words text-sm text-foreground"><strong>Reason:</strong> {item.reason}</p>
        {item.reviewNote && <p className="break-words text-sm text-muted-foreground"><strong>Review:</strong> {item.reviewNote}</p>}
        <p className="break-all text-xs text-muted-foreground">Request {item.id} · Created {new Date(item.createdAt).toLocaleString()}</p>
        {item.status === "pending" && !item.permissions.approve && <p className="text-xs text-muted-foreground">Awaiting review by another owner or admin.</p>}
        {item.status === "executing" && <p className="text-sm text-warning">Execution has been claimed. If it stalls or the outcome is unconfirmed, check the provider before taking another action. This request cannot be executed again.</p>}
        {item.failureReason && <p role="status" className="text-sm text-warning">{item.failureReason}</p>}
        <div className="flex flex-wrap gap-2">
          {item.permissions.preview && <Button variant="outline" disabled={busy} onClick={() => void showPreview(item)}>Preview</Button>}
          {item.permissions.approve && <Button disabled={busy} onClick={() => void openDecision(item, "approved")}>Approve</Button>}
          {item.permissions.reject && <Button variant="outline" disabled={busy} onClick={() => void openDecision(item, "rejected")}>Reject / withdraw</Button>}
          {item.permissions.execute && <Button disabled={busy} onClick={() => void openDecision(item, "execute")}>Execute approved action</Button>}
        </div>
        <details className="text-sm text-muted-foreground"><summary className="cursor-pointer">Target parameters and execution evidence</summary><pre className="mt-2 max-h-80 overflow-auto rounded bg-surface p-3 text-xs">{JSON.stringify({ payload: item.payload, result: item.result }, null, 2)}</pre></details>
        {preview?.id === item.id && <div><h3 className="text-sm font-medium">Read-only preview</h3><pre className="mt-2 max-h-80 overflow-auto rounded bg-surface p-3 text-xs text-muted-foreground">{JSON.stringify(preview.data, null, 2)}</pre></div>}
      </article>)}</div>}
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground"><span>{total} requests · Page {page} of {pages}</span><div className="flex gap-2"><Button variant="outline" disabled={page <= 1 || busy || loading} onClick={() => setPage(value => value - 1)}>Previous</Button><Button variant="outline" disabled={page >= pages || busy || loading} onClick={() => setPage(value => value + 1)}>Next</Button></div></div>
    <Dialog open={Boolean(selection)} onOpenChange={open => { if (!open && !busy) setSelection(null); }}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader>
      <DialogTitle>{selection?.decision === "execute" ? "Execute approved action" : selection?.decision === "approved" ? "Approve request" : "Reject or withdraw request"}</DialogTitle>
      <DialogDescription>{selection?.item.expectedEffect || "Review this request before continuing."}</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="space-y-4">
        {selection?.decision !== "execute" ? <label className="block text-sm">Review note (optional)<textarea maxLength={500} value={note} onChange={event => setNote(event.target.value)} disabled={busy} className="mt-2 w-full rounded-md border border-border bg-background p-2" /></label> :
          <><p className="text-sm text-muted-foreground">This sends a write request to the provider. Acknowledgement does not guarantee the rollout has finished. Confirm the target and expected effect above.</p>{requiresCode && <label className="block text-sm">Authenticator code<Input className="mt-2" autoComplete="one-time-code" inputMode="numeric" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} disabled={busy} /></label>}</>}
        {dialogError && <p role="alert" className="text-sm text-error">{dialogError}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setSelection(null)}>Close</Button><Button type="submit" disabled={busy || (selection?.decision === "execute" && requiresCode && !/^\d{6}$/.test(code))}>{busy ? "Saving…" : "Confirm"}</Button></DialogFooter>
      </form></DialogContent></Dialog>
  </div>;
}
