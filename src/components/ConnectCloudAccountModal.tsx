"use client";

/**
 * ConnectCloudAccountModal — connect a new cloud account (AWS / GCP / Azure)
 * or re-authenticate an existing one.
 *
 *  - Per-provider credential fields matching the server's expected shapes.
 *  - Short inline setup instructions for each provider.
 *  - Optional "demo data" mode (isMock=true, no credentials) shown when the
 *    deployment allows mock accounts (ALLOW_MOCK_ACCOUNTS=true).
 *  - Server errors (e.g. failed connection test) render inline.
 *  - On success: toast + optional one-click "Sync now" follow-up.
 */

import * as React from "react";
import { toast } from "sonner";
import { Cloud, FlaskConical, Info, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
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

type ProviderKey = "aws" | "gcp" | "azure";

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
      placeholder: "TEST_AWS_KEY…",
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
      placeholder: "XXXXXX-YYYYYY-ZZZZZZ",
      optional: true,
      hint: "Only needed for cost/billing data.",
    },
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
      grant read-only roles (Compute Viewer, Storage Viewer, Billing Viewer), then
      generate a JSON key and paste its full contents below.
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
};

const PROVIDER_LABELS: Record<ProviderKey, string> = {
  aws: "AWS",
  gcp: "GCP",
  azure: "Azure",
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
  /** Offer demo mode (server-side ALLOW_MOCK_ACCOUNTS). */
  allowMock?: boolean;
  /** Called after a successful connect/re-auth so the parent can refresh. */
  onSuccess?: () => void;
}

export default function ConnectCloudAccountModal({
  open,
  onOpenChange,
  mode = "create",
  account,
  allowMock = false,
  onSuccess,
}: ConnectCloudAccountModalProps) {
  const isReauth = mode === "reauth";
  const [provider, setProvider] = React.useState<ProviderKey>(
    account?.provider ?? "aws"
  );
  const [label, setLabel] = React.useState("");
  const [region, setRegion] = React.useState("");
  const [demoMode, setDemoMode] = React.useState(false);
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
      setDemoMode(false);
      setValues({});
      setFieldError(null);
      setServerError(null);
      setServerDetails([]);
      setSubmitting(false);
    }
  }, [open, account]);

  const showDemoToggle = allowMock && !isReauth;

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
      if ((values.billingAccountId ?? "").trim())
        credentials.billingAccountId = values.billingAccountId.trim();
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

    if (!isReauth && !demoMode && !label.trim()) {
      setFieldError("Give this connection a label so you can recognise it later.");
      return;
    }

    let credentials: Record<string, unknown> | null = null;
    if (!demoMode) {
      credentials = buildCredentials();
      if (!credentials) return;
    }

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
          isMock: demoMode,
          credentials: demoMode ? undefined : credentials,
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
          description: demoMode
            ? "Demo data is ready — sync now to populate the dashboard."
            : "Credentials verified and stored encrypted.",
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
          <DialogTitle className="flex items-center gap-2 font-display">
            <Cloud aria-hidden="true" className="h-5 w-5 text-accent-primary" />
            {isReauth ? `Re-authenticate ${account?.label ?? "account"}` : "Connect a cloud account"}
          </DialogTitle>
          <DialogDescription>
            {isReauth
              ? "Rotate the stored credentials for this account. They are verified before saving and encrypted at rest."
              : "Credentials are tested live before saving and stored encrypted at rest. Read-only access is all CloudUnify needs."}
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
              <TabsList className="w-full">
                {(["aws", "gcp", "azure"] as const).map((p) => (
                  <TabsTrigger key={p} value={p} className="flex-1">
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mr-1.5 h-2 w-2 rounded-full ring-1 ring-white/10",
                        p === "aws" && "bg-provider-aws",
                        p === "gcp" && "bg-provider-gcp",
                        p === "azure" && "bg-provider-azure"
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

          {/* Demo mode — only when the deployment allows mock accounts. */}
          {showDemoToggle ? (
            <div
              className={cn(
                "rounded-md border px-3 py-2.5 transition-colors",
                demoMode
                  ? "border-accent-primary/40 bg-accent-primary/10"
                  : "border-dashed border-border bg-surface/50"
              )}
            >
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={demoMode}
                  onChange={(e) => {
                    setDemoMode(e.target.checked);
                    setFieldError(null);
                    setServerError(null);
                    setServerDetails([]);
                  }}
                  className="mt-0.5 h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span>
                  <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <FlaskConical aria-hidden="true" className="h-3.5 w-3.5 text-accent-primary" />
                    Use demo data
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Skip credentials entirely — CloudUnify seeds realistic mock
                    resources and costs for this account.
                  </span>
                </span>
              </label>
            </div>
          ) : null}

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
                  placeholder={demoMode ? "Demo sandbox" : "e.g. AWS Production"}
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

          {/* Credentials — hidden entirely in demo mode. */}
          {!demoMode ? (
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
          ) : null}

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
              className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
            >
              {submitting ? (
                <>
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  {demoMode ? "Setting up…" : "Verifying…"}
                </>
              ) : isReauth ? (
                "Save credentials"
              ) : demoMode ? (
                "Create demo account"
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
    toast.success(`${label} synced`, {
      description: `${body?.resources ?? 0} resources, ${body?.costs ?? 0} cost records imported.`,
    });
  } catch (err) {
    toast.error(
      err instanceof ApiClientError || err instanceof Error
        ? err.message
        : "Sync failed"
    );
  }
}
