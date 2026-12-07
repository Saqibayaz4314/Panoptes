"use client";

/**
 * ConnectCloudAccountModal — connect a new cloud account (AWS / GCP / Azure / DigitalOcean / Hetzner / Linode)
 * or re-authenticate an existing one.
 *
 *  - Per-provider credential fields matching the server's expected shapes.
 *  - Short inline setup instructions for each provider.
 *  - Server errors (e.g. failed connection test) render inline.
 *  - On success: toast + optional one-click "Sync now" follow-up.
 */

import * as React from "react";
import { toast } from "sonner";
import { Cloud, Info, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import { validateGcpBillingConfig } from "@/lib/providers/gcpBillingConfig";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ApiClientError } from "@/lib/api";

type ProviderKey =
  | "aws"
  | "gcp"
  | "azure"
  | "digitalocean"
  | "hetzner"
  | "linode";

interface FieldDef {
  key: string;
  label: string;
  placeholder: string;
  type?: "text" | "password";
  optional?: boolean;
  hint?: string;
}

const PROVIDER_FIELDS: Record<ProviderKey, FieldDef[]> = {
  aws: [
    {
      key: "accessKeyId",
      label: "Access key ID",
      placeholder: "AKIA…",
    },
    {
      key: "secretAccessKey",
      label: "Secret access key",
      placeholder: "Enter IAM secret access key",
      type: "password",
    },
  ],
  gcp: [
    {
      key: "projectId",
      label: "Project ID",
      placeholder: "my-project-123",
      optional: true,
    },
    {
      key: "billingAccountId",
      label: "Billing account ID",
      placeholder: "012345-ABCDEF-6789AB",
      optional: true,
      hint: "Optional billing-account filter. Actual costs require the export table below.",
    },
    { key: "billingExportTable", label: "Billing export table", placeholder: "billing-project.dataset.gcp_billing_export_v1_…", optional: true,
      hint: "Standard or Detailed export: project.dataset.table. Leave blank for inventory only." },
    { key: "billingExportLocation", label: "Billing export location", placeholder: "US, EU or us-central1", optional: true,
      hint: "Required with an export table; must match the dataset location." },
    { key: "billingQueryProjectId", label: "Billing query project ID", placeholder: "billing-project", optional: true,
      hint: "Runs and bills the query here. Defaults to the export table's project." },
  ],
  azure: [
    { key: "tenantId", label: "Tenant ID", placeholder: "00000000-0000-…" },
    { key: "clientId", label: "Client (app) ID", placeholder: "00000000-0000-…" },
    {
      key: "clientSecret",
      label: "Client secret",
      placeholder: "••••••••",
      type: "password",
    },
    {
      key: "subscriptionId",
      label: "Subscription ID",
      placeholder: "00000000-0000-…",
    },
  ],
  digitalocean: [
    {
      key: "token",
      label: "Personal access token",
      placeholder: "dop_v1_…",
      type: "password",
    },
  ],
  hetzner: [
    {
      key: "apiToken",
      label: "API token",
      placeholder: "••••••••",
      type: "password",
      hint: "Read-write tokens are needed to start, stop and resize servers.",
    },
  ],
  linode: [
    {
      key: "apiToken",
      label: "API token",
      placeholder: "••••••••",
      type: "password",
    },
  ],
};

const PROVIDER_INSTRUCTIONS: Record<ProviderKey, React.ReactNode> = {
  aws: (
    <>
      Create an access key for a dedicated IAM user in the{" "}
      <span className="font-medium text-foreground">IAM console → Access keys</span>.
      Attach read-only policies only —{" "}
      <span className="font-mono text-[11px]">EC2ReadOnlyAccess</span>,{" "}
      <span className="font-mono text-[11px]">AmazonS3ReadOnlyAccess</span> and
      Cost Explorer read access are sufficient.
    </>
  ),
  gcp: (
    <>
      Create a service account in{" "}
      <span className="font-medium text-foreground">IAM → Service accounts</span>,
      grant scoped Compute/Storage reads, then generate a JSON key and paste it below.
      For actual costs, enable Standard or Detailed billing export to BigQuery. Grant this service account
      BigQuery Data Viewer on the export dataset/table and BigQuery Job User on the query project.
      BigQuery queries may incur Google charges; each import is capped at 1 GiB scanned.
      Costs are limited to the connected project, after credits, converted to USD using Google’s exported rate.
      Billing access is checked during Sync now. When re-authenticating, re-enter export fields to retain billing.
    </>
  ),
  azure: (
    <>
      Register an app in{" "}
      <span className="font-medium text-foreground">
        Azure AD → App registrations
      </span>
      , create a client secret, and grant it Reader on the subscription. You will
      need the tenant, application (client) and subscription IDs.
    </>
  ),
  digitalocean: (
    <>
      Create a token in{" "}
      <span className="font-medium text-foreground">API → Tokens</span> with
      read access to Droplets, Volumes and billing (write access too if you
      want to start, stop or resize Droplets from Panoptes).
    </>
  ),
  hetzner: (
    <>
      Create an API token in{" "}
      <span className="font-medium text-foreground">Security → API tokens</span>.
      Choose read &amp; write if you want to start, stop or resize servers from
      Panoptes. Hetzner has no billing API, so its spend is not shown.
    </>
  ),
  linode: (
    <>
      Create a token in{" "}
      <span className="font-medium text-foreground">My Profile → API Tokens</span>.
      Allow Linodes and Volumes (read-write for power actions) and Account
      read access for billing.
    </>
  ),
};

const PROVIDER_LABELS: Record<ProviderKey, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
  digitalocean: "DigitalOcean",
  hetzner: "Hetzner",
  linode: "Linode",
};

interface ReauthTarget {
  id: string;
  provider: ProviderKey;
  label: string;
}

export interface ConnectCloudAccountModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "create" connects a new account; "reauth" rotates credentials via PATCH. */
  mode?: "create" | "reauth";
  /** Required when mode is "reauth". */
  account?: ReauthTarget;
  /** Called after a successful connect/re-auth so the parent can refresh. */
  onSuccess?: () => void;
}

export default function ConnectCloudAccountModal({
  open,
  onOpenChange,
  mode = "create",
  account,
  onSuccess,
}: ConnectCloudAccountModalProps) {
  const isReauth = mode === "reauth";
  const [provider, setProvider] = React.useState<ProviderKey>(
    account?.provider ?? "aws"
  );
  const [label, setLabel] = React.useState("");
  const [region, setRegion] = React.useState("");
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [serverDetails, setServerDetails] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);

  // Reset the form whenever the dialog opens.
  React.useEffect(() => {
    if (open) {
      setProvider(account?.provider ?? "aws");
      setLabel("");
      setRegion("");
      setValues({});
      setFieldError(null);
      setServerError(null);
      setServerDetails([]);
      setSubmitting(false);
    }
  }, [open, account]);

  function setField(key: string, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
    setFieldError(null);
  }

  /** Collect + client-side validate credentials for the active provider. */
  function buildCredentials(): Record<string, unknown> | null {
    if (provider === "gcp") {
      const sa = (values.serviceAccountJson ?? "").trim();
      if (!sa) {
        setFieldError("Paste the service-account key JSON to continue.");
        return null;
      }
      try {
        const parsed = JSON.parse(sa);
        if (typeof parsed !== "object" || parsed === null) {
          setFieldError("The service-account key must parse to a JSON object.");
          return null;
        }
      } catch {
        setFieldError(
          "That does not look like valid JSON — paste the full key file contents."
        );
        return null;
      }
      const credentials: Record<string, unknown> = { serviceAccountJson: sa };
      if ((values.projectId ?? "").trim())
        credentials.projectId = values.projectId.trim();
      for (const key of ["billingAccountId", "billingExportTable", "billingExportLocation", "billingQueryProjectId"]) {
        if ((values[key] ?? "").trim()) credentials[key] = values[key].trim();
      }
      const billingErrors = validateGcpBillingConfig(credentials);
      if (billingErrors.length) { setFieldError(billingErrors.join(". ")); return null; }
      return credentials;
    }

    const fields = PROVIDER_FIELDS[provider];
    const credentials: Record<string, unknown> = {};
    for (const field of fields) {
      const v = (values[field.key] ?? "").trim();
      if (!field.optional && !v) {
        setFieldError(`“${field.label}” is required.`);
        return null;
      }
      if (v) credentials[field.key] = v;
    }
    return credentials;
  }

  async function handleSubmit() {
    setServerError(null);
    setServerDetails([]);
    setFieldError(null);

    if (!isReauth && !label.trim()) {
      setFieldError("Give this connection a label so you can recognise it later.");
      return;
    }

    const credentials = buildCredentials();
    if (!credentials) return;

    setSubmitting(true);
    try {
      if (isReauth && account) {
        const res = await fetch(`/api/cloud-accounts/${account.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ credentials }),
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          throwServerError(body, res.status);
          return;
        }
        toast.success(`Re-authenticated ${account.label}`);
        onOpenChange(false);
        onSuccess?.();
        return;
      }

      const res = await fetch("/api/cloud-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          label: label.trim(),
          region: region.trim() || undefined,
          credentials,
        }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throwServerError(body, res.status);
        return;
      }

      const createdId: string | undefined = body?.account?.id;
      onOpenChange(false);
      onSuccess?.();

      if (createdId) {
        toast.success(`${label.trim()} connected`, {
          description: "Credentials verified and stored encrypted.",
          action: {
            label: "Sync now",
            onClick: () => void triggerSync(createdId, label.trim()),
          },
        });
      } else {
        toast.success(`${label.trim()} connected`);
      }
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : "Something went wrong — try again."
      );
    } finally {
      setSubmitting(false);
    }
  }

  function throwServerError(body: unknown, status: number) {
    const errorText =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `Request failed (${status})`;
    const details =
      body && typeof body === "object" && Array.isArray((body as { details?: unknown }).details)
        ? ((body as { details: unknown[] }).details as unknown[]).map(String)
        : [];
    setServerError(errorText);
    setServerDetails(details);
    setSubmitting(false);
  }

  const fields = PROVIDER_FIELDS[provider];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Cloud aria-hidden="true" className="h-5 w-5 text-accent-primary" />
            {isReauth ? `Re-authenticate ${account?.label ?? "account"}` : "Connect a cloud account"}
          </DialogTitle>
          <DialogDescription>
            {isReauth
              ? "Rotate the stored credentials for this account. They are verified before saving and encrypted at rest."
              : "Basic connection access is tested before saving. Credentials are encrypted at rest. Billing and optional cloud actions require their own permissions."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Provider picker — fixed when re-authenticating. */}
          {!isReauth ? (
            <Tabs
              value={provider}
              onValueChange={(v) => {
                setProvider(v as ProviderKey);
                setValues({});
                setFieldError(null);
                setServerError(null);
                setServerDetails([]);
              }}
            >
              <TabsList className="grid w-full grid-cols-3 h-auto">
                {(["aws", "gcp", "azure", "digitalocean", "hetzner", "linode"] as const).map((p) => (
                  <TabsTrigger key={p} value={p} className="flex-1">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mr-1.5 h-2 w-2 rounded-full ring-1 ring-border",
                        p === "aws" && "bg-provider-aws",
                        p === "gcp" && "bg-provider-gcp",
                        p === "azure" && "bg-provider-azure",
                        p === "digitalocean" && "bg-provider-digitalocean",
                        p === "hetzner" && "bg-provider-hetzner",
                        p === "linode" && "bg-provider-linode"
                      )}
                    />
                    {PROVIDER_LABELS[p]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          ) : (
            <p className="rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              Provider:{" "}
              <span className="font-medium text-foreground">
                {PROVIDER_LABELS[provider]}
              </span>
            </p>
          )}

          {/* Label + default region */}
          {!isReauth ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="connect-label">Label</Label>
                <Input
                  id="connect-label"
                  value={label}
                  onChange={(e) => {
                    setLabel(e.target.value);
                    setFieldError(null);
                  }}
                  placeholder="e.g. AWS Production"
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="connect-region">
                  Default region <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="connect-region"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  placeholder="e.g. us-east-1"
                  disabled={submitting}
                />
              </div>
            </div>
          ) : null}

          {/* Credentials */}
          <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-md border border-border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-primary" />
                <p>{PROVIDER_INSTRUCTIONS[provider]}</p>
              </div>

              {provider === "gcp" ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="cred-serviceAccountJson">
                      Service-account key JSON
                    </Label>
                    <Textarea
                      id="cred-serviceAccountJson"
                      value={values.serviceAccountJson ?? ""}
                      onChange={(e) => setField("serviceAccountJson", e.target.value)}
                      placeholder='{ "type": "service_account", "project_id": "…" }'
                      rows={6}
                      className="font-mono text-xs"
                      disabled={submitting}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {fields.map((field) => (
                      <div key={field.key} className="space-y-1.5">
                        <Label htmlFor={`cred-${field.key}`}>
                          {field.label}{" "}
                          {field.optional ? (
                            <span className="text-muted-foreground">(optional)</span>
                          ) : null}
                        </Label>
                        <Input
                          id={`cred-${field.key}`}
                          value={values[field.key] ?? ""}
                          onChange={(e) => setField(field.key, e.target.value)}
                          placeholder={field.placeholder}
                          disabled={submitting}
                        />
                        {field.hint ? (
                          <p className="text-[11px] text-muted-foreground">{field.hint}</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {fields.map((field) => (
                    <div key={field.key} className="space-y-1.5">
                      <Label htmlFor={`cred-${field.key}`}>
                        {field.label}{" "}
                        {field.optional ? (
                          <span className="text-muted-foreground">(optional)</span>
                        ) : null}
                      </Label>
                      <Input
                        id={`cred-${field.key}`}
                        type={field.type ?? "text"}
                        value={values[field.key] ?? ""}
                        onChange={(e) => setField(field.key, e.target.value)}
                        placeholder={field.placeholder}
                        autoComplete="off"
                        disabled={submitting}
                      />
                      {field.hint ? (
                        <p className="text-[11px] text-muted-foreground">{field.hint}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
          </div>

          {/* Inline errors: client validation first, then server responses. */}
          {fieldError ? (
            <p role="alert" className="text-sm text-accent-error">
              {fieldError}
            </p>
          ) : null}
          {serverError ? (
            <div
              role="alert"
              className="rounded-md border border-accent-error/30 bg-accent-error/10 px-3 py-2.5 text-sm text-accent-error"
            >
              <p>{serverError}</p>
              {serverDetails.length > 0 ? (
                <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs">
                  {serverDetails.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={submitting}
              className="bg-primary text-primary-foreground hover:bg-primary-hover"
            >
              {submitting ? (
                <>
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  Verifying…
                </>
              ) : isReauth ? (
                "Save credentials"
              ) : (
                "Connect account"
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

async function triggerSync(accountId: string, label: string) {
  try {
    const res = await fetch(`/api/cloud-accounts/${accountId}/sync`, {
      method: "POST",
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const message =
        body && typeof body === "object" && "error" in body
          ? String((body as { error: unknown }).error)
          : `Sync failed (${res.status})`;
      toast.error(`Sync failed for ${label}`, { description: message });
      return;
    }
    const partial = body?.syncHealth?.status === "partial";
    const notify = partial ? toast.warning : toast.success;
    notify(partial ? `${label} synced with gaps` : `${label} synced`, {
      description: partial ? "Review collection details in Settings for missing inventory or billing data."
        : `${body?.resources ?? 0} resources, ${body?.costs ?? 0} cost records imported.`,
    });
  } catch (err) {
    toast.error(
      err instanceof ApiClientError || err instanceof Error
        ? err.message
        : "Sync failed"
    );
  }
}
