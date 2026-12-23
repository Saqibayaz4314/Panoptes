import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET } from "../route";
import { requireSessionOrApiKey } from "@/lib/session";
import { getOrgAccountIds, getOrgClusterIds } from "@/lib/orgCache";

vi.mock("@/lib/db", () => ({ connectDB: vi.fn() }));
vi.mock("@/lib/session", () => ({
  requireSessionOrApiKey: vi.fn(async () => ({ organizationId: "example-org" })),
  toAuthErrorResponse: (error: unknown) => { throw error; },
}));
vi.mock("@/lib/orgCache", () => ({
  getOrgAccountIds: vi.fn(),
  getOrgClusterIds: vi.fn(),
}));

it.each(["type", "provider", "status"])("rejects invalid %s before inventory lookup", async field => {
  const request = new NextRequest("http://localhost/api/resources?" + field + "=unsupported");
  const response = await GET(request);
  expect(requireSessionOrApiKey).toHaveBeenCalledWith(request, "resources:read");
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "Invalid " + field + " filter" });
  expect(getOrgAccountIds).not.toHaveBeenCalled();
  expect(getOrgClusterIds).not.toHaveBeenCalled();
});
