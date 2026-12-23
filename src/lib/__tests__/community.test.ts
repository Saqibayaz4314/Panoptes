import { expect, it } from "vitest";
import { MockProvider } from "@/lib/providers/mock";
import { formatMoney } from "@/lib/billing/plans";
import { MEMBER_MANAGER_ROLES, WRITE_ROLES } from "@/lib/roles";
import { buildResourceFilter, MATCH_NOTHING_ID } from "@/app/api/resources/_lib/filter";

it("keeps viewer and membership permissions distinct", () => {
  expect(WRITE_ROLES).not.toContain("viewer");
  expect(MEMBER_MANAGER_ROLES).not.toContain("member");
  expect(MEMBER_MANAGER_ROLES).toContain("admin");
});

it("keeps an empty workspace closed under a wildcard search", () => {
  const filter = buildResourceFilter({ accountIds: [], clusterIds: [], q: ".*", region: "west" });
  expect(filter.$and?.[0]).toEqual({ _id: MATCH_NOTHING_ID });
  expect(filter.$and?.[2].$or?.[0].name.$regex).toBe("\\.\\*");
});

it("returns a bounded synthetic billing window and renders minor units", async () => {
  const provider = new MockProvider({
    accountId: "demo-tenant", label: "Sandbox", provider: "aws", isMock: true, credentials: {},
  });
  const costs = await provider.listCosts(15);
  expect(new Set(costs.map(row => row.periodStart.toISOString())).size).toBe(12);
  expect(costs.every(row => row.currency === "USD" && row.amount >= 0)).toBe(true);
  expect(formatMoney(1299, "USD")).toBe("$12.99");
});
