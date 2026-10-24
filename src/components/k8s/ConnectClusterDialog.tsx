"use client";

/**
 * ConnectClusterDialog — Phase 2 Module B.
 *
 * Connects a Kubernetes cluster: name + provider + kubeconfig. The kubeconfig
 * is POSTed once, encrypted server-side, and NEVER echoed back — the field is
 * cleared on close. The API tests the connection before saving.
 */

import * as React from "react";
import { toast } from "sonner";
import { Network } from "lucide-react";

import { apiPostJSON, type K8sClusterItem, type K8sClusterProvider } from "@/lib/api";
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
import { Textarea } from "@/components/ui/textarea";

const PROVIDER_OPTIONS: { value: K8sClusterProvider; label: string }[] = [
  { value: "eks", label: "Amazon EKS" },
  { value: "gke", label: "Google GKE" },
  { value: "aks", label: "Azure AKS" },
  { value: "self-managed", label: "Self-managed" },
];

interface ConnectClusterDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called after a successful connect so the cluster list refreshes. */
  onSaved?: () => void;
}

export default function ConnectClusterDialog({
  open,
  onOpenChange,
  onSaved,
}: ConnectClusterDialogProps) {
  const [name, setName] = React.useState("");
  const [provider, setProvider] = React.useState<K8sClusterProvider>("eks");
  const [kubeconfig, setKubeconfig] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  // Reset the form every time the dialog opens — the kubeconfig in
  // particular must never linger in component state.
  React.useEffect(() => {
    if (open) {
      setName("");
      setProvider("eks");
      setKubeconfig("");
      setSaving(false);
    }
  }, [open]);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Give the cluster a name");
      return;
    }
    if (kubeconfig.trim().length === 0) {
      toast.error("Paste a kubeconfig to continue");
      return;
    }
    setSaving(true);
    try {
      await apiPostJSON<K8sClusterItem>("/api/k8s-clusters", {
        name: trimmed,
        provider,
        kubeconfig: kubeconfig.trim(),
      });
      toast.success(`Cluster "${trimmed}" connected`, {
        description: "Connection verified and kubeconfig encrypted.",
      });
      // Wipe the credential from client state immediately.
      setKubeconfig("");
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error("Could not connect cluster", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-surface sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-foreground">
            <Network aria-hidden="true" className="h-4 w-4 text-accent-primary" />
            Connect Kubernetes cluster
          </DialogTitle>
          <DialogDescription>
            The kubeconfig is tested, encrypted and stored in the vault. It is
            never shown again after you save.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="k8s-name" className="text-xs text-muted-foreground">
                Cluster name
              </Label>
              <Input
                id="k8s-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="prod-cluster"
                className="h-9 border-border bg-background"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Provider</Label>
              <Select
                value={provider}
                onValueChange={(value) => setProvider(value as K8sClusterProvider)}
              >
                <SelectTrigger aria-label="Cluster provider" className="h-9 border-border bg-background text-xs">
                  <SelectValue placeholder="Provider" />
                </SelectTrigger>
                <SelectContent>
                  {PROVIDER_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="text-xs">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="k8s-kubeconfig" className="text-xs text-muted-foreground">
              Kubeconfig (YAML)
            </Label>
            <Textarea
              id="k8s-kubeconfig"
              value={kubeconfig}
              onChange={(event) => setKubeconfig(event.target.value)}
              placeholder={"apiVersion: v1\nkind: Config\nclusters:\n  - cluster:\n      server: https://…"}
              rows={8}
              autoComplete="off"
              spellCheck={false}
              className="border-border bg-background font-mono text-xs"
            />
            <p className="text-[11px] text-muted-foreground">
              Must point at an https:// API server. Max 512 KB.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving}
            onClick={() => onOpenChange(false)}
            className="border-border"
          >
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={() => void handleSave()}>
            {saving ? "Connecting…" : "Connect cluster"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
