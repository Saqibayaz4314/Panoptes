export interface Field {
  key: string;
  type?: "number" | "boolean" | "json-file" | "text-file" | "list";
  required?: boolean;
  choices?: string[];
  description?: string;
}

export interface Command {
  name: string;
  description: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  args?: string[];
  query?: Record<string, Field>;
  body?: Record<string, Field>;
  fixedQuery?: Record<string, string>;
  fixedBody?: Record<string, unknown>;
  select?: string;
  download?: boolean;
  public?: boolean;
  confirm?: boolean;
  twoFactor?: boolean;
  providerFilter?: string;
  resourceType?: string;
  example?: string;
}

const field = (key: string, required = false, type?: Field["type"], choices?: string[]): Field => ({ key, required, type, choices });
const pagination = { page: field("page", false, "number"), limit: field("limit", false, "number") };
const provider = field("provider", false, undefined, ["aws", "azure", "gcp", "digitalocean", "hetzner", "linode"]);
const inventory = { ...pagination, provider, region: field("region"), status: field("status"), tag: field("tag"), search: field("q"), sort: field("sort"), order: field("dir", false, undefined, ["asc", "desc"]) };
const exportInventory = { provider, region: field("region"), status: field("status"), tag: field("tag"), search: field("q") };
const recommendationFilters = { ...pagination, provider, type: field("type"), status: field("status"), severity: field("severity") };
const deliveryFilters = { status: field("status"), limit: field("limit", false, "number"), before: field("before") };
const commands: Command[] = [];

function add(name: string, method: Command["method"], path: string, description: string, options: Partial<Command> = {}): void {
  commands.push({ name, method, path, description, confirm: method !== "GET", ...options });
}

add("status", "GET", "/health", "Check server health", { public: true });
add("whoami", "GET", "/auth/session", "Show the signed-in user and organization");
add("overview", "GET", "/dashboard/overview", "Show the dashboard summary");
add("search", "GET", "/search", "Search cloud resources", { args: ["query"], query: { query: field("q") } });
add("resources list", "GET", "/resources", "List synced resources", { query: { ...inventory, type: field("type") } });
add("resources stats", "GET", "/resources/stats", "Show inventory counts", { query: { provider } });
add("resources export", "GET", "/resources/export", "Download inventory CSV", { query: { ...exportInventory, type: field("type") }, download: true });
for (const [group, type] of [["vm", "vm"], ["storage", "storage"]]) {
  add(`${group} list`, "GET", "/resources", `List ${group} resources across clouds`, { query: inventory, fixedQuery: { type } });
  add(`${group} export`, "GET", "/resources/export", `Export ${group} inventory as CSV`, { query: exportInventory, fixedQuery: { type }, download: true });
}
for (const action of ["start", "stop", "restart"]) {
  add(`vm ${action}`, "POST", `/resources/:id/${action}`, `${action} one VM by Panoptes resource ID`, { args: ["id"], twoFactor: true, resourceType: "vm", example: `pnpt aws vm ${action} RESOURCE_ID` });
}
add("accounts list", "GET", "/cloud-accounts", "List connected cloud accounts", { providerFilter: "accounts", query: { provider } });
add("accounts connect", "POST", "/cloud-accounts", "Connect a cloud account", { body: { provider: { ...provider, required: true }, name: field("label", true), region: field("region"), "credentials-file": field("credentials", false, "json-file") }, example: "pnpt aws accounts connect --name staging --credentials-file credentials.json" });
add("accounts update", "PATCH", "/cloud-accounts/:id", "Update an account label, region or credentials", { args: ["id"], body: { name: field("label"), region: field("region"), "credentials-file": field("credentials", false, "json-file") } });
for (const action of ["test", "sync"]) add(`accounts ${action}`, "POST", `/cloud-accounts/:id/${action}`, `${action} a connected account`, { args: ["id"] });
add("accounts disconnect", "DELETE", "/cloud-accounts/:id", "Disconnect an account from Panoptes", { args: ["id"], twoFactor: true });
for (const action of ["summary", "trend", "by-service", "forecast", "plans", "invoices"]) add(`billing ${action}`, "GET", `/billing/${action}`, `Show billing ${action}`, { public: action === "plans", query: action === "by-service" ? { provider } : {} });
add("billing export", "GET", "/billing/export", "Download billing report", { download: true, query: { provider, months: field("months", false, "number") } });
add("billing checkout", "POST", "/billing/checkout", "Create a Pro checkout link (owner only)", { fixedBody: { plan: "pro" } });
add("billing portal", "POST", "/billing/portal", "Get the billing portal link (owner only)");
add("subscription show", "GET", "/subscription", "Show subscription and usage");
add("schedules list", "GET", "/schedules", "List VM auto-stop schedules");
add("schedules create", "POST", "/schedules", "Schedule daily VM auto-stop", { body: { resource: field("resourceId", true), time: field("cronTime", true), timezone: field("timezone") }, example: 'pnpt schedules create --resource RESOURCE_ID --time 18:30 --timezone Asia/Karachi' });
add("schedules update", "PATCH", "/schedules/:id", "Update an auto-stop schedule", { args: ["id"], body: { time: field("cronTime"), timezone: field("timezone"), enabled: field("enabled", false, "boolean") } });
add("schedules delete", "DELETE", "/schedules/:id", "Remove an auto-stop schedule", { args: ["id"] });
add("alerts list", "GET", "/alerts", "List budget alert rules");
add("alerts create", "POST", "/alerts", "Create a budget threshold", { body: { amount: field("thresholdAmount", true, "number"), provider } });
add("alerts update", "PATCH", "/alerts/:id", "Update a budget alert", { args: ["id"], body: { amount: field("thresholdAmount", false, "number"), provider, triggered: field("triggered", false, "boolean") } });
add("alerts reset", "PATCH", "/alerts/:id", "Re-arm a triggered alert", { args: ["id"], fixedBody: { triggered: false } });
add("alerts delete", "DELETE", "/alerts/:id", "Delete an alert rule", { args: ["id"] });
add("anomalies list", "GET", "/anomalies", "List cost anomalies", { query: { status: field("status") } });
for (const [action, status] of [["acknowledge", "acknowledged"], ["dismiss", "dismissed"]]) add(`anomalies ${action}`, "PATCH", "/anomalies/:id", `${action} an anomaly`, { args: ["id"], fixedBody: { status } });
add("security summary", "GET", "/security/summary", "Summarize security posture");
add("security findings", "GET", "/security/findings", "List security findings", { query: { status: field("status"), severity: field("severity") } });
add("security scan", "POST", "/security/scan", "Scan one account, or all connected accounts", { body: { account: field("accountId") } });
for (const [action, status] of [["acknowledge", "acknowledged"], ["resolve", "resolved"]]) add(`security ${action}`, "PATCH", "/security/findings/:id", `${action} a finding`, { args: ["id"], fixedBody: { status } });
add("security export", "GET", "/security/export", "Download security findings", { download: true, query: { status: field("status"), severity: field("severity"), format: field("format", false, undefined, ["csv", "xml"]) } });
add("optimization summary", "GET", "/optimization/summary", "Summarize estimated savings");
add("optimization list", "GET", "/optimization/recommendations", "List cost recommendations", { query: recommendationFilters });
add("optimization scan", "POST", "/optimization/scan", "Scan for optimization recommendations");
add("optimization update", "PATCH", "/optimization/recommendations/:id", "Update recommendation tracking status (does not remediate)", { args: ["id"], body: { status: field("status", true, undefined, ["open", "dismissed", "implemented"]) } });
add("optimization export", "GET", "/optimization/recommendations/export", "Download optimization report", { query: recommendationFilters, download: true });
add("approvals list", "GET", "/action-requests", "List action requests", { query: { ...pagination, status: field("status") } });
add("approvals request", "POST", "/action-requests", "Request an infrastructure action", { body: { action: field("actionType", true, undefined, ["vm_start", "vm_stop", "vm_restart", "vm_resize", "bucket_block_public", "sg_revoke_rule"]), account: field("cloudAccountId", true), resource: field("resourceId"), reason: field("reason", true), "payload-file": field("payload", false, "json-file") } });
for (const [action, status] of [["approve", "approved"], ["reject", "rejected"]]) add(`approvals ${action}`, "PATCH", "/action-requests/:id", `${action} a request`, { args: ["id"], fixedBody: { status }, body: { note: field("reviewNote") } });
add("approvals execute", "POST", "/action-requests/:id/execute", "Execute a supported approved action", { args: ["id"], twoFactor: true });
add("approvals dry-run", "POST", "/action-requests/:id/dry-run", "Preview what an approved request would change (no mutation)", { args: ["id"], confirm: false });
add("iac list", "GET", "/iac-states", "List Terraform state metadata", { select: "states" });
add("iac upload", "POST", "/iac-states", "Upload Terraform state for drift detection", { body: { account: field("cloudAccountId", true), name: field("sourceLabel", true), "state-file": field("tfstate", true, "json-file") } });
add("iac check", "POST", "/iac-states/:id/check", "Check a state against synced cloud resources", { args: ["id"] });
add("iac delete", "DELETE", "/iac-states/:id", "Delete an uploaded state", { args: ["id"] });
add("drift summary", "GET", "/drift/summary", "Show open drift counts");
add("drift findings", "GET", "/iac-states", "List drift findings", { select: "findings" });
add("drift resolve", "PATCH", "/drift/findings/:id", "Mark drift as resolved", { args: ["id"], fixedBody: { status: "resolved" } });
add("drift export", "GET", "/iac-drift/export", "Download drift report", { download: true });
add("k8s clusters list", "GET", "/k8s-clusters", "List connected Kubernetes clusters");
add("k8s clusters connect", "POST", "/k8s-clusters", "Connect a Kubernetes cluster", { body: { name: field("name", true), provider: field("provider", true, undefined, ["eks", "gke", "aks", "self-managed"]), "kubeconfig-file": field("kubeconfig", false, "text-file") } });
add("k8s clusters delete", "DELETE", "/k8s-clusters/:id", "Disconnect a cluster", { args: ["id"], twoFactor: true });
add("k8s clusters sync", "POST", "/k8s-clusters/:id/sync", "Sync a cluster", { args: ["id"] });
for (const [group, type] of [["nodes", "k8s-node"], ["pods", "k8s-pod"]]) add(`k8s ${group}`, "GET", "/resources", `List synced Kubernetes ${group}`, { query: { ...pagination, search: field("q"), status: field("status"), namespace: field("region") }, fixedQuery: { type } });
for (const action of ["namespaces", "metrics", "events"]) add(`k8s ${action}`, "GET", `/k8s-clusters/:id/${action}`, `Show cluster ${action}`, { args: ["id"], query: action === "events" ? { namespace: field("namespace"), type: field("type", false, undefined, ["Normal", "Warning"]), since: field("since") } : {} });
add("k8s logs", "GET", "/resources/:id/pod-logs", "Read the latest pod log snapshot (not live follow)", { args: ["id"] });
add("k8s pod restart", "POST", "/resources/:id/pod-restart", "Restart a pod by Panoptes resource ID", { args: ["id"], twoFactor: true });
add("k8s pod delete", "DELETE", "/k8s-clusters/:cluster/pods/:namespace/:name", "Delete one pod", { args: ["cluster", "namespace", "name"], body: { reason: field("reason", true) }, twoFactor: true });
add("k8s deployments list", "GET", "/k8s-clusters/:id/deployments", "List cluster deployments", { args: ["id"] });
add("k8s deployments scale", "POST", "/k8s-clusters/:cluster/deployments/:namespace/:name/scale", "Scale a deployment (0-20 replicas)", { args: ["cluster", "namespace", "name"], body: { replicas: field("replicas", true, "number") }, twoFactor: true });
add("k8s deployments rollout", "GET", "/k8s-clusters/:cluster/deployments/:namespace/:name/rollout", "Show deployment rollout history", { args: ["cluster", "namespace", "name"] });
add("k8s deployments rollback", "POST", "/k8s-clusters/:cluster/deployments/:namespace/:name/rollback", "Request a rollback to a previous revision (approval required)", { args: ["cluster", "namespace", "name"], body: { reason: field("reason", true), revision: field("revision", false, "number") } });
add("k8s deployments restart", "POST", "/k8s-clusters/:cluster/deployments/:namespace/:name/restart", "Request a rollout restart (approval required)", { args: ["cluster", "namespace", "name"], body: { reason: field("reason", true) } });
add("ai ask", "POST", "/ai/query", "Ask the cloud copilot (advisory only)", { args: ["question"], body: { question: field("question", true) }, confirm: false });
add("ai history", "GET", "/ai/history", "Show copilot query history", { query: { limit: field("limit", false, "number"), before: field("before") } });
add("ai config", "GET", "/ai/config", "Show AI configuration availability");
add("reports executive", "GET", "/reports/executive", "Show executive report");
add("reports export", "GET", "/reports/executive/export", "Download executive report", { download: true });
add("reports pdf", "GET", "/reports/executive/pdf", "Download the executive report as PDF", { download: true });
add("reports scheduled list", "GET", "/reports/scheduled", "List scheduled executive report emails");
add("reports scheduled create", "POST", "/reports/scheduled", "Schedule a weekly or monthly executive report email", {
  body: {
    name: field("name", true),
    frequency: field("frequency", true, undefined, ["weekly", "monthly"]),
    "day-of-week": field("dayOfWeek", false, "number"),
    "day-of-month": field("dayOfMonth", false, "number"),
    recipients: field("recipients", true, "list"),
    pdf: field("includePdf", false, "boolean"),
  },
  example: 'pnpt reports scheduled create --name "Weekly exec" --frequency weekly --recipients cfo@acme.io,ceo@acme.io',
});
add("reports scheduled update", "PATCH", "/reports/scheduled/:id", "Update a scheduled report (cadence, recipients, pause)", {
  args: ["id"],
  body: {
    name: field("name"),
    frequency: field("frequency", false, undefined, ["weekly", "monthly"]),
    "day-of-week": field("dayOfWeek", false, "number"),
    "day-of-month": field("dayOfMonth", false, "number"),
    recipients: field("recipients", false, "list"),
    pdf: field("includePdf", false, "boolean"),
    enabled: field("enabled", false, "boolean"),
  },
});
add("reports scheduled delete", "DELETE", "/reports/scheduled/:id", "Remove a scheduled report and its history", { args: ["id"] });
add("reports scheduled deliveries", "GET", "/reports/scheduled/:id/deliveries", "Show delivery history for a scheduled report", { args: ["id"] });
add("reports scheduled send-now", "POST", "/reports/scheduled/:id/send-now", "Email the scheduled report immediately", { args: ["id"] });
add("reports share-links list", "GET", "/reports/share-links", "List executive report share links");
add("reports share-links create", "POST", "/reports/share-links", "Create a shareable read-only executive report link", {
  body: { name: field("name", true), "expires-in": field("expiresInDays", false, "number"), "accent-color": field("accentColor") },
  example: 'pnpt reports share-links create --name "Q4 board pack" --expires-in 14',
});
add("reports share-links revoke", "DELETE", "/reports/share-links/:id", "Revoke a share link immediately", { args: ["id"] });
add("audit list", "GET", "/audit-logs", "Search the audit log", { query: { ...pagination, action: field("action"), search: field("q"), from: field("from"), to: field("to") } });
add("audit export", "GET", "/audit-logs/export", "Download audit CSV", { download: true });
add("team list", "GET", "/users", "List organization members");
add("team role", "PATCH", "/users/:id", "Change a member role", { args: ["id"], body: { role: field("role", true, undefined, ["admin", "member", "viewer"]) } });
add("invitations list", "GET", "/invitations", "List team invitations");
add("invitations create", "POST", "/invitations", "Invite a team member", { body: { email: field("email", true), role: field("role", true, undefined, ["admin", "member", "viewer"]) } });
add("invitations revoke", "DELETE", "/invitations/:id", "Revoke an invitation", { args: ["id"] });
add("invitations resend", "POST", "/invitations/:id/resend", "Resend or recover an invitation email", { args: ["id"] });
add("orgs list", "GET", "/organizations", "List your organizations and roles");
add("orgs switch", "POST", "/organizations/switch", "Switch the active organization", { body: { org: field("organizationId", true) }, confirm: false });
add("orgs transfer", "POST", "/organizations/transfer-ownership", "Transfer organization ownership to a member", { body: { user: field("newOwnerUserId", true) }, twoFactor: true });
add("orgs delete", "DELETE", "/organizations", "Delete the current organization and all its data", { twoFactor: true });
add("sessions list", "GET", "/sessions", "List your active sign-in sessions");
add("sessions revoke", "DELETE", "/sessions/:id", "Sign out one of your sessions", { args: ["id"] });
add("sessions sign-out-everywhere", "POST", "/sessions/sign-out-everywhere", "Sign out of every session on all devices");
add("slack list", "GET", "/slack", "List Slack integrations");
add("slack connect", "POST", "/slack", "Connect Slack using a file containing its webhook URL", { body: { "url-file": field("webhookUrl", true, "text-file"), channel: field("channelName") } });
add("slack update", "PATCH", "/slack/:id", "Enable or disable a Slack integration", { args: ["id"], body: { active: field("active", true, "boolean") } });
add("slack delete", "DELETE", "/slack/:id", "Disconnect Slack", { args: ["id"] });
add("slack test", "POST", "/slack/:id/test", "Send a test Slack notification", { args: ["id"] });
add("webhooks list", "GET", "/webhooks", "List outbound webhooks");
add("webhooks create", "POST", "/webhooks", "Create an outbound webhook; returns signing secret once", { body: { "url-file": field("url", true, "text-file"), events: field("events", true, "list") } });
add("webhooks update", "PATCH", "/webhooks/:id", "Update a webhook", { args: ["id"], body: { "url-file": field("url", false, "text-file"), events: field("events", false, "list"), active: field("active", false, "boolean") } });
add("webhooks delete", "DELETE", "/webhooks/:id", "Delete a webhook", { args: ["id"] });
add("webhooks test", "POST", "/webhooks/:id/ping", "Send a webhook test event", { args: ["id"] });
add("webhooks rotate-secret", "POST", "/webhooks/:id/rotate-secret", "Rotate a signing secret; save the returned secret", { args: ["id"] });
for (const group of ["slack", "webhooks"]) add(`${group} deliveries`, "GET", `/${group}/:id/deliveries`, "Inspect notification deliveries", { args: ["id"], query: deliveryFilters });
add("deliveries show", "GET", "/deliveries/:id", "Show one delivery and its attempts", { args: ["id"] });
add("deliveries retry", "POST", "/deliveries/:id/redeliver", "Re-deliver a notification", { args: ["id"] });
add("account export", "GET", "/account/data", "Download your account data", { download: true });
add("account delete", "DELETE", "/account/data", "Request account data deletion (server retention policy applies)", { body: { reason: field("reason", true), scope: field("scope", true, undefined, ["user", "organization"]) }, twoFactor: true });
add("account password", "POST", "/auth/change-password", "Change your password using hidden prompts");
add("account register", "POST", "/auth/register", "Register an account; password is prompted securely", { public: true, body: { name: field("name", true), email: field("email", true), organization: field("organizationName"), "invite-file": field("inviteToken", false, "text-file") } });
add("account forgot-password", "POST", "/auth/forgot-password", "Request a password reset email", { public: true, body: { email: field("email", true) } });
add("account reset-password", "POST", "/auth/reset-password", "Reset password with the emailed token", { public: true, body: { email: field("email", true), "token-file": field("token", true, "text-file") } });
add("invitations lookup", "GET", "/invitations/lookup", "Inspect an invitation before registering", { public: true, query: { "token-file": field("token", true, "text-file") } });
add("account 2fa status", "GET", "/settings/two-factor", "Show two-factor enrollment status");
for (const [action, wireAction] of [["enroll", "enroll"], ["enable", "verify-enable"], ["disable", "disable"]]) add(`account 2fa ${action}`, "POST", "/settings/two-factor", `${action} two-factor authentication`, { fixedBody: { action: wireAction } });
add("api-keys list", "GET", "/settings/api-keys", "List organization API keys (masked)", { select: "keys" });
add("api-keys create", "POST", "/settings/api-keys", "Create a scoped API key; the secret is shown exactly once", { body: { name: field("name", true), scopes: field("scopes", true, "list", ["security:read", "resources:read", "billing:read"]) }, example: 'pnpt api-keys create --name ci --scopes "resources:read,billing:read"' });
add("api-keys revoke", "DELETE", "/settings/api-keys/:id", "Revoke an API key immediately", { args: ["id"] });
add("ip-allowlist show", "GET", "/settings/ip-allowlist", "Show the sign-in IP allowlist and your current IP");
add("ip-allowlist add", "POST", "/settings/ip-allowlist", "Add a CIDR to the sign-in IP allowlist (owner only)", { body: { cidr: field("cidr", true), "confirm-lockout": field("confirmLockout", false, "boolean") }, fixedBody: { action: "add" }, example: "pnpt ip-allowlist add --cidr 203.0.113.0/24" });
add("ip-allowlist remove", "POST", "/settings/ip-allowlist", "Remove a CIDR from the sign-in IP allowlist (owner only)", { body: { cidr: field("cidr", true), "confirm-lockout": field("confirmLockout", false, "boolean") }, fixedBody: { action: "remove" }, example: "pnpt ip-allowlist remove --cidr 203.0.113.0/24 --confirm-lockout true" });
add("promo-links list", "GET", "/settings/promo-links", "List promotional signup links", { select: "links" });
add("promo-links create", "POST", "/settings/promo-links", "Create a promotional signup link with an extended trial", { body: { "trial-days": field("trialDays", false, "number"), "no-ai": field("noAi", false, "boolean"), "max-uses": field("maxUses", false, "number"), "expires-in": field("expiresInDays", false, "number") }, example: "pnpt promo-links create --trial-days 60 --no-ai true --expires-in 14" });
add("promo-links delete", "DELETE", "/settings/promo-links/:id", "Delete a promo link; its signups fall back to the standard trial", { args: ["id"] });
add("passkeys list", "GET", "/auth/passkeys", "List your enrolled passkeys (metadata only)", { select: "passkeys" });
add("passkeys delete", "DELETE", "/auth/passkeys/:id", "Remove one of your passkeys", { args: ["id"] });

export const COMMANDS = commands;
export const GLOBAL_OPTIONS = ["help", "version", "server", "profile", "output", "json", "timeout", "yes", "non-interactive", "no-color", "file", "overwrite"];

export function normalizeWords(words: string[]): { words: string[]; provider?: string } {
  const normalized = [...words];
  let cloud: string | undefined;
  if (["aws", "azure", "gcp", "digitalocean", "hetzner", "linode"].includes(normalized[0])) cloud = normalized.shift();
  if (normalized[0] === "health") normalized[0] = "status";
  if (normalized[0] === "profiles") normalized[0] = "profile";
  if (normalized[0] === "s3" && cloud === "aws") normalized[0] = "storage";
  if (normalized[0] === "iac" && normalized[1] === "states") normalized.splice(1, 1);
  return { words: normalized, provider: cloud };
}
