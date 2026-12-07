/**
 * db.ts pool tuning — Vercel serverless gets a small, eager-to-close pool;
 * local/Docker keeps the original defaults. Also guards the global promise
 * cache (dev hot-reload pattern).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock("mongoose", () => ({ default: { connect: mocks.connect } }));

const g = globalThis as unknown as { mongoose?: { conn: unknown } };

describe("connectDB pool options", () => {
  beforeEach(() => {
    vi.resetModules();
    delete g.mongoose;
    mocks.connect.mockReset();
    mocks.connect.mockResolvedValue({});
    process.env.MONGODB_URI = "mongodb://localhost/test";
  });

  afterEach(() => {
    delete process.env.VERCEL;
    delete g.mongoose;
  });

  async function connect() {
    const { connectDB } = await import("@/lib/db");
    await connectDB();
  }

  it("uses a small eager-close pool on Vercel serverless", async () => {
    process.env.VERCEL = "1";
    await connect();
    expect(mocks.connect).toHaveBeenCalledWith("mongodb://localhost/test", {
      serverSelectionTimeoutMS: 5000,
      minPoolSize: 0,
      maxPoolSize: 5,
      maxIdleTimeMS: 10000,
    });
  });

  it("keeps the original local/Docker pool defaults off Vercel", async () => {
    delete process.env.VERCEL;
    await connect();
    expect(mocks.connect).toHaveBeenCalledWith("mongodb://localhost/test", {
      serverSelectionTimeoutMS: 5000,
      minPoolSize: 2,
      maxPoolSize: 10,
    });
  });

  it("reuses the cached connection promise across calls", async () => {
    const { connectDB } = await import("@/lib/db");
    await connectDB();
    await connectDB();
    expect(mocks.connect).toHaveBeenCalledTimes(1);
  });

  it("resets the cached promise so a failed connect retries", async () => {
    const { connectDB } = await import("@/lib/db");
    mocks.connect.mockRejectedValueOnce(new Error("offline"));
    await expect(connectDB()).rejects.toThrow("offline");
    mocks.connect.mockResolvedValueOnce({});
    await expect(connectDB()).resolves.toBeTruthy();
    expect(mocks.connect).toHaveBeenCalledTimes(2);
  });
});
