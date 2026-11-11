import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ connect: vi.fn(), command: vi.fn(), incidents: vi.fn(), connection: { db: undefined as undefined | { command: ReturnType<typeof vi.fn> } } }));
vi.mock("mongoose", () => ({ default: { connection: mocks.connection } }));
vi.mock("@/lib/db", () => ({ connectDB: mocks.connect }));
vi.mock("@/models/SystemIncident", () => ({ default: { find: () => ({ sort: () => ({ limit: () => ({ select: () => ({ lean: mocks.incidents }) }) }) }) } }));
import { GET } from "../route";
beforeEach(() => {
  vi.resetAllMocks();
  for (const key of ["MONGODB_URI", "NEXTAUTH_SECRET", "NEXTAUTH_URL", "CREDENTIAL_ENCRYPTION_KEY"]) vi.stubEnv(key, "test-secret-value");
  mocks.connection.db = { command: mocks.command };
  mocks.command.mockResolvedValue({ ok: 1 });
  mocks.incidents.mockResolvedValue([]);
  vi.spyOn(process, "memoryUsage").mockReturnValue({ rss: 1000, heapUsed: 100, heapTotal: 200, external: 0, arrayBuffers: 0 });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("public health contract", () => {
  it("exposes only status-page availability and public incidents, not runtime diagnostics", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Object.keys(body).sort()).toEqual(["incidents", "status", "subsystems", "timestamp"]);
    expect(body.status).toBe("healthy");
    expect(body.subsystems).toEqual({ database: "healthy", memory: "healthy" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(JSON.stringify(body)).not.toContain("test-secret-value");
  });
  it("reports outages without exposing database errors", async () => {
    mocks.command.mockRejectedValue(new Error("mongodb://private-database/internal"));
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.status).toBe("unhealthy");
    expect(JSON.stringify(body)).not.toContain("private-database");
  });
  it("does not report a healthy database when the connection handle is absent", async () => {
    mocks.connection.db = undefined;
    const response = await GET();
    expect(response.status).toBe(503);
    expect((await response.json()).subsystems.database).toBe("offline");
  });
  it("reports missing configuration without naming the missing variable", async () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", "");
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("CREDENTIAL_ENCRYPTION_KEY");
  });
  it("keeps public incidents and degraded status compatible with the status page", async () => {
    mocks.incidents.mockResolvedValue([{ _id: "incident", title: "Service degraded", status: "monitoring", createdAt: new Date("2026-11-11T00:00:00Z") }]);
    const response = await GET();
    expect(response.status).toBe(206);
    const body = await response.json();
    expect(body.status).toBe("degraded");
    expect(body.incidents[0]).toEqual({ id: "incident", title: "Service degraded", status: "monitoring", startedAt: "2026-11-11T00:00:00.000Z" });
  });
});
