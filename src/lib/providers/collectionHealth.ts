/** Customer-safe collection evidence. Never put raw SDK errors or credentials here. */
export interface CollectionIssue {
  scope: "vms" | "storage" | "costs" | "inventory";
  status: "partial" | "unavailable" | "unsupported";
  code: string;
  message: string;
}

export interface SyncHealth {
  checkedAt: Date;
  status: "complete" | "partial" | "failed";
  issues: CollectionIssue[];
}

/** Per-provider-instance diagnostics, reset separately for each collection call. */
export class CollectionHealth {
  private issues: CollectionIssue[] = [];

  clear(scope: CollectionIssue["scope"]): void {
    this.issues = this.issues.filter((issue) => issue.scope !== scope);
  }

  add(issue: CollectionIssue): void {
    if (!this.issues.some((item) => item.scope === issue.scope && item.code === issue.code)) {
      this.issues.push({ ...issue });
    }
  }

  snapshot(): CollectionIssue[] {
    return this.issues.map((issue) => ({ ...issue }));
  }
}

/** Missing from an incomplete scan is not proof of deletion. A quota is also incomplete. */
export function sweepableResourceTypes(issues: CollectionIssue[], skippedByPlan: number): Array<"vm" | "storage"> {
  if (skippedByPlan > 0 || issues.some((issue) => issue.scope === "inventory")) return [];
  const types: Array<"vm" | "storage"> = [];
  if (!issues.some((issue) => issue.scope === "vms")) types.push("vm");
  if (!issues.some((issue) => issue.scope === "storage")) types.push("storage");
  return types;
}
