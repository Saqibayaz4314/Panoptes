import { describe, expect, it } from "vitest";
import { NAV_ITEMS, isNavActive } from "../navigation";

// Every route the old flat sidebar exposed must still be reachable.
const LEGACY_ROUTES = [
  "/", "/vms", "/storage", "/kubernetes", "/billing", "/optimization", "/alerts",
  "/anomalies", "/security", "/security/events", "/executive", "/action-requests", "/copilot",
  "/iac-drift", "/audit-log", "/plans", "/settings",
];

describe("navigation", () => {
  it("keeps every legacy route", () => {
    const hrefs = NAV_ITEMS.map((i) => i.href).sort();
    expect(hrefs).toEqual([...LEGACY_ROUTES].sort());
  });
  it("has unique hrefs", () => {
    expect(new Set(NAV_ITEMS.map((i) => i.href)).size).toBe(NAV_ITEMS.length);
  });
  it("matches active routes by segment, not prefix", () => {
    expect(isNavActive("/", "/")).toBe(true);
    expect(isNavActive("/vms", "/")).toBe(false);
    expect(isNavActive("/settings/team", "/settings")).toBe(true);
    expect(isNavActive("/settingsx", "/settings")).toBe(false);
  });
});
