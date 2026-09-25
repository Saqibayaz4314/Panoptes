"use client";

/**
 * OnboardingWizard — first-run 3-step wizard (spec §8.9).
 *
 * Steps: Connect AWS → Connect GCP → Connect Azure → Finish.
 * Every provider step is skippable, shows step-by-step instructions on
 * obtaining read-only credentials, validates + encrypts via the existing
 * POST /api/cloud-accounts endpoint, and renders connection errors inline.
 * A prominent "Use demo data instead" shortcut seeds three mock accounts.
 */

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronLeft,
  FlaskConical,
  Loader2,
  Lock,
  SkipForward,
  Upload,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type ProviderKey = "aws" | "gcp" | "azure";
type StepStatus = "pending" | "connected" | "skipped";

const PROVIDERS: ProviderKey[] = ["aws", "gcp", "azure"];

const PROVIDER_META: Record<
  ProviderKey,
  { name: string; dotClass: string; labelPlaceholder: string }
> = {
  aws: {
    name: "AWS",
    dotClass: "bg-provider-aws",
    labelPlaceholder: "e.g. AWS Production",
  },
  gcp: {
    name: "GCP",
    dotClass: "bg-provider-gcp",
    labelPlaceholder: "e.g. GCP Staging",
  },
  azure: {
    name: "Azure",
    dotClass: "bg-provider-azure",
    labelPlaceholder: "e.g. Azure Client A",
  },
};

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
    { key: "accessKeyId", label: "Access key ID", placeholder: "AKIA…" },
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
      hint: "Defaults to the key's project_id when omitted.",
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
    { key: "tenantId", label: "Tenant (directory) ID", placeholder: "00000000-0000-…" },
    { key: "clientId", label: "Client (application) ID", placeholder: "00000000-0000-…" },
    {
      key: "clientSecret",
      label: "Client secret",
      placeholder: "••••••••",
      type: "password",
    },
    { key: "subscriptionId", label: "Subscription ID", placeholder: "00000000-0000-…" },
  ],
};

/** Numbered, copy-accurate setup instructions per provider (mirrored in README). */
const PROVIDER_INSTRUCTIONS: Record<ProviderKey, React.ReactNode[]> = {
  aws: [
    <>
      Open the <strong>IAM console</strong> and create a dedicated IAM user
      (e.g. <Mono>panoptes-reader</Mono>) under{" "}
      <strong>Users → Create user</strong>.
    </>,
    <>
      Attach <strong>read-only policies only</strong>:{" "}
      <Mono>EC2ReadOnlyAccess</Mono>, <Mono>AmazonS3ReadOnlyAccess</Mono> and
      Cost Explorer read access.
    </>,
    <>
      <strong>Note:</strong> Cost Explorer must be enabled separately in the{" "}
      <strong>Billing console → Cost Explorer</strong> before cost data will
      flow — otherwise billing numbers stay empty.
    </>,
    <>
      On the user&apos;s <strong>Security credentials</strong> tab, choose{" "}
      <strong>Create access key</strong> (usage: Other / CLI) and copy the{" "}
      <strong>Access key ID</strong> and <strong>Secret access key</strong>.
    </>,
    <>Enter both values below.</>,
  ],
  gcp: [
    <>
      In the <strong>Google Cloud Console</strong>, go to{" "}
      <strong>IAM &amp; Admin → Service Accounts → Create service account</strong>.
    </>,
    <>
      Grant read-only roles: <strong>Viewer</strong>, or the narrower{" "}
      <strong>Compute Viewer</strong> + <strong>Storage Viewer</strong>{" "}
      (+ <strong>Billing Viewer</strong> for cost data).
    </>,
    <>
      Open the new service account → <strong>Keys → Add key → Create new
      key → JSON</strong>.
    </>,
    <>
      Paste the <strong>full contents</strong> of the downloaded JSON file
      below (or upload it), then submit.
    </>,
  ],
  azure: [
    <>
      In the <strong>Azure portal</strong>, go to{" "}
      <strong>Microsoft Entra ID → App registrations → New registration</strong>{" "}
      — or run{" "}
      <Mono>az ad sp create-for-rbac --role Reader --scope /subscriptions/&lt;id&gt;</Mono>{" "}
      in the CLI.
    </>,
    <>
      Under <strong>Certificates &amp; secrets → New client secret</strong>,
      create a secret and copy its <strong>Value</strong> immediately (it is
      shown only once).
    </>,
    <>
      Grant the app <strong>Reader</strong> on the subscription (Subscription →{" "}
      <strong>Access control (IAM) → Add role assignment</strong>).
    </>,
    <>
      Gather the <strong>Tenant (Directory) ID</strong>, <strong>Client
      (Application) ID</strong> and <strong>Subscription ID</strong>, and enter
      all four values below.
    </>,
  ],
};

function Mono({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded bg-surface-hover px-1 py-0.5 font-mono text-[11px] text-foreground">
      {children}
    </code>
  );
}

interface CreateAccountResult {
  id: string;
}

async function createAccount(payload: {
  provider: ProviderKey;
  label: string;
  region?: string;
  isMock?: boolean;
  credentials?: Record<string, unknown>;
}): Promise<CreateAccountResult> {
  const res = await fetch("/api/cloud-accounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const errorText =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `Request failed (${res.status})`;
    const details =
      body && typeof body === "object" && Array.isArray((body as { details?: unknown }).details)
        ? ((body as { details: unknown[] }).details as unknown[]).map(String)
        : [];
    const err = new Error(errorText) as Error & { details?: string[] };
    err.details = details;
    throw err;
  }
  return { id: String(body?.account?.id ?? "") };
}

/** Fire-and-forget first sync so the dashboard has data right away. */
async function triggerSync(accountId: string, label: string): Promise<void> {
  try {
    const res = await fetch(`/api/cloud-accounts/${accountId}/sync`, {
      method: "POST",
    });
    const body = await res.json().catch(() => null);
    if (res.ok) {
      toast.success(`${label} synced`, {
        description: `${body?.resources ?? 0} resources, ${body?.costs ?? 0} cost records imported.`,
      });
    }
  } catch {
    // Non-fatal: the cron sync will pick the account up later.
  }
}

export interface OnboardingWizardProps {
  userName: string;
  allowMock: boolean;
}

export default function OnboardingWizard({
  userName,
  allowMock,
}: OnboardingWizardProps) {
  const router = useRouter();

  const [step, setStep] = React.useState<"select" | ProviderKey | "finish">("select");
  const [statuses, setStatuses] = React.useState<Record<ProviderKey, StepStatus>>({
    aws: "pending",
    gcp: "pending",
    azure: "pending",
  });

  // Per-provider form state (survives back-navigation between steps).
  const [labels, setLabels] = React.useState<Record<ProviderKey, string>>({
    aws: "",
    gcp: "",
    azure: "",
  });
  const [values, setValues] = React.useState<Record<ProviderKey, Record<string, string>>>({
    aws: {},
    gcp: {},
    azure: {},
  });

  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [serverDetails, setServerDetails] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [demoLoading, setDemoLoading] = React.useState(false);

  const connectedCount = PROVIDERS.filter(
    (p) => statuses[p] === "connected"
  ).length;

  function goToFinish() {
    setFieldError(null);
    setServerError(null);
    setServerDetails([]);
    setStep("finish");
  }

  function skipCurrent() {
    if (step !== "select" && step !== "finish") {
      setStatuses((prev) => ({ ...prev, [step]: "skipped" }));
    }
    goToFinish();
  }

  /** Client-side credential validation, mirroring ConnectCloudAccountModal. */
  function buildCredentials(
    provider: ProviderKey
  ): Record<string, unknown> | null {
    const v = values[provider];

    if (provider === "gcp") {
      const sa = (v.serviceAccountJson ?? "").trim();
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
      if ((v.projectId ?? "").trim()) credentials.projectId = v.projectId.trim();
      if ((v.billingAccountId ?? "").trim())
        credentials.billingAccountId = v.billingAccountId.trim();
      return credentials;
    }

    const credentials: Record<string, unknown> = {};
    for (const field of PROVIDER_FIELDS[provider]) {
      const val = (v[field.key] ?? "").trim();
      if (!field.optional && !val) {
        setFieldError(`“${field.label}” is required.`);
        return null;
      }
      if (val) credentials[field.key] = val;
    }
    return credentials;
  }

  async function connectProvider(provider: ProviderKey) {
    setFieldError(null);
    setServerError(null);
    setServerDetails([]);

    const label = labels[provider].trim() || `${PROVIDER_META[provider].name} account`;
    const credentials = buildCredentials(provider);
    if (!credentials) return;

    setSubmitting(true);
    try {
      const { id } = await createAccount({ provider, label, credentials });
      setStatuses((prev) => ({ ...prev, [provider]: "connected" }));
      toast.success(`${label} connected`, {
        description: "Credentials verified and stored encrypted.",
      });
      if (id) void triggerSync(id, label);
      goToFinish();
    } catch (err) {
      const e = err as Error & { details?: string[] };
      setServerError(e.message ?? "Connection failed — try again.");
      setServerDetails(e.details ?? []);
    } finally {
      setSubmitting(false);
    }
  }

  /** One-click demo path: three mock accounts, synced, then home. */
  async function createDemoAccounts() {
    setDemoLoading(true);
    setServerError(null);
    setServerDetails([]);
    try {
      const created: { id: string; label: string }[] = [];
      for (const provider of PROVIDERS) {
        const label = `Demo ${PROVIDER_META[provider].name}`;
        const { id } = await createAccount({ provider, label, isMock: true });
        created.push({ id, label });
      }
      toast.success("Demo workspace ready", {
        description: "Three mock accounts created — syncing resources now.",
      });
      await Promise.all(
        created.map(({ id, label }) => triggerSync(id, label))
      );
      router.push("/");
    } catch (err) {
      const e = err as Error & { details?: string[] };
      setServerError(e.message ?? "Could not create demo accounts.");
      setServerDetails(e.details ?? []);
    } finally {
      setDemoLoading(false);
    }
  }

  function handleGcpFileUpload(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setValues((prev) => ({
        ...prev,
        gcp: { ...prev.gcp, serviceAccountJson: text },
      }));
      setFieldError(null);
    };
    reader.readAsText(file);
  }

  const provider = step !== "select" && step !== "finish" ? step : null;

  return (
    <div className="mx-auto max-w-3xl">
      {/* Header -------------------------------------------------------------- */}
      <header className="mb-8">
        <p className="text-xs font-medium uppercase tracking-[0.14em] text-accent-primary">
          Setup · {step === "select" ? "Step 1 of 2" : step === "finish" ? "Finished" : "Step 2 of 2"}
        </p>
        <h1 className="mt-1.5 font-display text-3xl font-semibold tracking-tight text-foreground">
          {userName ? `Welcome, ${userName.split(" ")[0]}. ` : ""}
          Let&apos;s connect your clouds.
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
          Panoptes unifies AWS, GCP and Azure into one calm view. Connect one
          provider at a time — read-only access is all we need, every step can
          be skipped, and you can finish later from Settings.
        </p>
      </header>

      {/* Progress indicator / Header --------------------------------------------------- */}
      <ol aria-label="Onboarding progress" className="mb-8 flex items-center justify-center gap-0">
        <li className="flex flex-col items-center gap-2">
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold", step === "select" ? "border-accent-primary bg-accent-primary/10 text-accent-primary" : "border-accent-success bg-accent-success/10 text-accent-success")}>
            {step === "select" ? "1" : <Check className="h-4 w-4" />}
          </span>
          <span className="text-xs font-medium text-foreground">Select Cloud</span>
        </li>
        <div className={cn("h-px w-16 mx-4", step !== "select" ? "bg-accent-success" : "bg-border")} />
        <li className="flex flex-col items-center gap-2">
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold", step !== "select" && step !== "finish" ? "border-accent-primary bg-accent-primary/10 text-accent-primary" : step === "finish" ? "border-accent-success bg-accent-success/10 text-accent-success" : "border-border bg-surface text-muted-foreground")}>
            {step === "finish" ? <Check className="h-4 w-4" /> : "2"}
          </span>
          <span className="text-xs font-medium text-foreground">Connect</span>
        </li>
        <div className={cn("h-px w-16 mx-4", step === "finish" ? "bg-accent-success" : "bg-border")} />
        <li className="flex flex-col items-center gap-2">
          <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold", step === "finish" ? "border-accent-primary bg-accent-primary/10 text-accent-primary" : "border-border bg-surface text-muted-foreground")}>
            3
          </span>
          <span className="text-xs font-medium text-foreground">Finish</span>
        </li>
      </ol>

      {/* Demo shortcut — prominent on step 1 ---------------------------------- */}
      {allowMock && step === "select" ? (
        <div className="mb-6 flex flex-col gap-3 rounded-lg border border-accent-primary/30 bg-accent-primary/5 px-4 py-4 sm:flex-row sm:items-center">
          <div className="flex-1">
            <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <FlaskConical aria-hidden="true" className="h-4 w-4 text-accent-primary" />
              Just exploring?
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Skip credentials entirely — we&apos;ll create three mock accounts
              with realistic resources and spend so you can tour the dashboard.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => void createDemoAccounts()}
            disabled={demoLoading || submitting}
            className="shrink-0 bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
          >
            {demoLoading ? (
              <>
                <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                Setting up…
              </>
            ) : (
              <>
                Use demo data instead
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </>
            )}
          </Button>
        </div>
      ) : null}

      {/* Provider steps -------------------------------------------------------- */}
      {step === "select" ? (
        <section aria-labelledby="select-provider" className="rounded-xl border border-border bg-surface p-6 sm:p-10 text-center">
          <h2 id="select-provider" className="font-display text-2xl font-semibold tracking-tight text-foreground mb-6">
            Which cloud provider would you like to connect?
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {PROVIDERS.map((p) => (
              <button
                key={p}
                onClick={() => setStep(p)}
                className="group relative flex flex-col items-center justify-center gap-4 rounded-xl border border-border bg-background p-8 transition-all hover:border-accent-primary hover:bg-accent-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-primary"
              >
                <span className={cn("absolute right-4 top-4 h-2.5 w-2.5 rounded-full opacity-50 group-hover:opacity-100 transition-opacity", PROVIDER_META[p].dotClass)} />
                <h3 className="text-xl font-bold text-foreground">{PROVIDER_META[p].name}</h3>
                <p className="text-xs text-muted-foreground group-hover:text-foreground/80 transition-colors">
                  Connect your {PROVIDER_META[p].name} infrastructure
                </p>
              </button>
            ))}
          </div>
          <div className="mt-8">
            <Button variant="ghost" onClick={goToFinish}>Skip for now</Button>
          </div>
        </section>
      ) : provider !== null ? (
        <section
          aria-labelledby={`onboarding-${provider}`}
          className="rounded-xl border border-border bg-surface p-5 sm:p-6"
        >
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={cn(
                "h-2.5 w-2.5 rounded-full",
                PROVIDER_META[provider].dotClass
              )}
            />
            <h2
              id={`onboarding-${provider}`}
              className="font-display text-xl font-semibold tracking-tight text-foreground"
            >
              Connect {PROVIDER_META[provider].name}
            </h2>
          </div>

          <div className="mt-5 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            {/* Instructions */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Where to get credentials
              </h3>
              <ol className="mt-3 space-y-2.5">
                {PROVIDER_INSTRUCTIONS[provider].map((line, i) => (
                  <li key={i} className="flex gap-2.5 text-xs leading-relaxed text-muted-foreground">
                    <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full border border-border bg-surface-hover text-[10px] font-medium text-foreground">
                      {i + 1}
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 flex items-start gap-1.5 rounded-md border border-border bg-surface-hover/50 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                <Lock aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 text-accent-success" />
                Credentials are verified live before saving, then encrypted with
                AES-256-GCM. Read-only access is all Panoptes ever needs.
              </p>
            </div>

            {/* Form */}
            <div className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor={`ob-label-${provider}`}>Label</Label>
                <Input
                  id={`ob-label-${provider}`}
                  value={labels[provider]}
                  onChange={(e) => {
                    setLabels((prev) => ({ ...prev, [provider]: e.target.value }));
                    setFieldError(null);
                  }}
                  placeholder={PROVIDER_META[provider].labelPlaceholder}
                  disabled={submitting}
                />
              </div>

              {provider === "gcp" ? (
                <>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="ob-sa-json">Service-account key JSON</Label>
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium text-accent-primary transition-colors hover:text-accent-primary-hover">
                        <Upload aria-hidden="true" className="h-3 w-3" />
                        Upload file
                        <input
                          type="file"
                          accept="application/json,.json"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) handleGcpFileUpload(file);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                    <Textarea
                      id="ob-sa-json"
                      value={values.gcp.serviceAccountJson ?? ""}
                      onChange={(e) => {
                        setValues((prev) => ({
                          ...prev,
                          gcp: { ...prev.gcp, serviceAccountJson: e.target.value },
                        }));
                        setFieldError(null);
                      }}
                      placeholder='{ "type": "service_account", "project_id": "…" }'
                      rows={6}
                      className="font-mono text-xs"
                      disabled={submitting}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {PROVIDER_FIELDS.gcp.map((field) => (
                      <CredentialField
                        key={field.key}
                        provider="gcp"
                        field={field}
                        value={values.gcp[field.key] ?? ""}
                        disabled={submitting}
                        onChange={(val) => {
                          setValues((prev) => ({
                            ...prev,
                            gcp: { ...prev.gcp, [field.key]: val },
                          }));
                          setFieldError(null);
                        }}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {PROVIDER_FIELDS[provider].map((field) => (
                    <CredentialField
                      key={field.key}
                      provider={provider}
                      field={field}
                      value={values[provider][field.key] ?? ""}
                      disabled={submitting}
                      onChange={(val) => {
                        setValues((prev) => ({
                          ...prev,
                          [provider]: { ...prev[provider], [field.key]: val },
                        }));
                        setFieldError(null);
                      }}
                    />
                  ))}
                </div>
              )}

              {fieldError ? (
                <p role="alert" className="text-sm text-accent-error">
                  {fieldError}
                </p>
              ) : null}
              {serverError ? (
                <ServerErrorBox error={serverError} details={serverDetails} />
              ) : null}

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={skipCurrent}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Skip for now
                  <SkipForward aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
                <Button
                  type="button"
                  onClick={() => void connectProvider(provider)}
                  disabled={submitting}
                  className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
                >
                  {submitting ? (
                    <>
                      <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                      Verifying…
                    </>
                  ) : (
                    <>
                      Connect {PROVIDER_META[provider].name}
                      <ArrowRight aria-hidden="true" className="h-4 w-4" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : step === "finish" ? (
        /* Final step ---------------------------------------------------------- */
        <section
          aria-labelledby="onboarding-finish"
          className="rounded-xl border border-border bg-surface p-6 text-center sm:p-10"
        >
          <h2
            id="onboarding-finish"
            className="font-display text-2xl font-semibold tracking-tight text-foreground"
          >
            {connectedCount === 0
              ? "All set — you can connect accounts later."
              : connectedCount === 3
                ? "All three clouds connected. Nice."
                : `${connectedCount} ${connectedCount === 1 ? "cloud" : "clouds"} connected.`}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            {connectedCount === 0
              ? "The dashboard is empty until you connect a provider — you can do that anytime from Settings or by restarting this wizard."
              : "Resources and spend sync automatically every few minutes. Anything you skipped can be connected later from Settings."}
          </p>

          <ul className="mx-auto mt-6 max-w-xs space-y-2 text-left">
            {PROVIDERS.map((p) => (
              <li
                key={p}
                className="flex items-center gap-2.5 rounded-md border border-border bg-surface-hover/40 px-3 py-2 text-sm"
              >
                <span
                  aria-hidden="true"
                  className={cn("h-2.5 w-2.5 rounded-full", PROVIDER_META[p].dotClass)}
                />
                <span className="flex-1 text-foreground">{PROVIDER_META[p].name}</span>
                <span
                  className={cn(
                    "text-xs font-medium",
                    statuses[p] === "connected"
                      ? "text-accent-success"
                      : statuses[p] === "skipped"
                        ? "text-muted-foreground"
                        : "text-muted-foreground"
                  )}
                >
                  {statuses[p] === "connected"
                    ? "Connected"
                    : statuses[p] === "skipped"
                      ? "Skipped"
                      : "Not started"}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button
              type="button"
              onClick={() => {
                if (connectedCount > 0) {
                  toast.success("Syncing your resources in the background...");
                }
                router.push("/");
              }}
              className="bg-accent-primary text-primary-foreground hover:bg-accent-primary-hover"
            >
              Go to Dashboard
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Button>
            {connectedCount < 3 ? (
              <Button type="button" variant="ghost" onClick={() => setStep("select")}>
                Connect another account
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Back navigation -------------------------------------------------------- */}
      {step !== "select" && step !== "finish" ? (
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setStep("select")}
            disabled={submitting}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft aria-hidden="true" className="h-4 w-4" />
            Back to provider selection
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function CredentialField({
  provider,
  field,
  value,
  disabled,
  onChange,
}: {
  provider: ProviderKey;
  field: FieldDef;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`ob-${provider}-${field.key}`}>
        {field.label}{" "}
        {field.optional ? (
          <span className="text-muted-foreground">(optional)</span>
        ) : null}
      </Label>
      <Input
        id={`ob-${provider}-${field.key}`}
        type={field.type ?? "text"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={field.placeholder}
        autoComplete="off"
        disabled={disabled}
      />
      {field.hint ? (
        <p className="text-[11px] text-muted-foreground">{field.hint}</p>
      ) : null}
    </div>
  );
}

function ServerErrorBox({
  error,
  details,
}: {
  error: string;
  details: string[];
}) {
  return (
    <div
      role="alert"
      className="rounded-md border border-accent-error/30 bg-accent-error/10 px-3 py-2.5 text-sm text-accent-error"
    >
      <p className="flex items-start gap-2">
        <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
        {error}
      </p>
      {details.length > 0 ? (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-9 text-xs">
          {details.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
