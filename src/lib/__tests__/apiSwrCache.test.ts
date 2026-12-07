/**
 * Client SWR cache (src/lib/api.ts) — stale-while-revalidate semantics:
 * instant cached reads, background revalidation, per-URL inflight dedup,
 * stale-preserved-on-failure, and wholesale invalidation on every mutation
 * helper. Auth GET headers stay `cache: "no-store"` (never shared caching).
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.hoisted(() => vi.fn());
vi.stubGlobal("fetch", fetchMock);

import {
  apiDelete,
  apiGetCached,
  apiPatch,
  apiPost,
  apiPostJSON,
  clearApiCache,
} from "@/lib/api";

function okResponse(data: unknown) {
  return { ok: true, status: 200, json: async () => data };
}

function errorResponse(status: number, message: string) {
  return { ok: false, status, json: async () => ({ error: message }) };
}

describe("apiGetCached SWR cache", () => {
  beforeEach(() => {
    clearApiCache();
    fetchMock.mockReset();
  });

  it("fetches once and serves later calls from cache within the TTL", async () => {
    fetchMock.mockResolvedValue(okResponse({ items: [1] }));
    const first = await apiGetCached<{ items: number[] }>("/api/x");
    const second = await apiGetCached<{ items: number[] }>("/api/x");
    expect(first).toEqual({ items: [1] });
    expect(second).toEqual({ items: [1] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps auth GETs on no-store fetches (no shared caching headers)", async () => {
    fetchMock.mockResolvedValue(okResponse({ ok: true }));
    await apiGetCached("/api/x");
    expect(fetchMock).toHaveBeenCalledWith("/api/x", {
      method: "GET",
      cache: "no-store",
    });
  });

  it("serves the stale value immediately and revalidates past the TTL", async () => {
    let resolveSecond: ((r: unknown) => void) | undefined;
    fetchMock.mockResolvedValueOnce(okResponse({ v: 1 }));
    await apiGetCached<{ v: number }>("/api/x");
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSecond = resolve;
        })
    );
    const stale = await apiGetCached<{ v: number }>("/api/x", { ttlMs: 0 });
    expect(stale).toEqual({ v: 1 });
    resolveSecond?.(okResponse({ v: 2 }));
    await vi.waitFor(async () => {
      const fresh = await apiGetCached<{ v: number }>("/api/x");
      expect(fresh).toEqual({ v: 2 });
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the stale entry when a background revalidation fails", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ v: 1 }));
    await apiGetCached<{ v: number }>("/api/x");
    fetchMock.mockResolvedValueOnce(errorResponse(500, "boom"));
    const stale = await apiGetCached<{ v: number }>("/api/x", { ttlMs: 0 });
    expect(stale).toEqual({ v: 1 });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    // A cold cache still surfaces the error like a plain apiGet.
    fetchMock.mockResolvedValueOnce(errorResponse(500, "boom"));
    await expect(apiGetCached("/api/y")).rejects.toThrow("boom");
  });

  it("deduplicates concurrent cold-cache requests per URL", async () => {
    let resolveFetch: ((r: unknown) => void) | undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    const first = apiGetCached<{ v: number }>("/api/x");
    const second = apiGetCached<{ v: number }>("/api/x");
    resolveFetch?.(okResponse({ v: 7 }));
    expect(await first).toEqual({ v: 7 });
    expect(await second).toEqual({ v: 7 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears the whole cache when apiPostJSON runs (writes never serve stale reads)", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ v: 1 }));
    await apiGetCached<{ v: number }>("/api/x");
    fetchMock.mockResolvedValueOnce(okResponse({ done: true }));
    await apiPostJSON("/api/mutate", { a: 1 });
    fetchMock.mockResolvedValueOnce(okResponse({ v: 3 }));
    const fresh = await apiGetCached<{ v: number }>("/api/x");
    expect(fresh).toEqual({ v: 3 });
  });

  it("clears the cache for apiPost, apiPatch and apiDelete too", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ v: "seed" }));
    await apiGetCached<{ v: string }>("/api/x");
    const mutations: [string, () => Promise<unknown>][] = [
      ["post", () => apiPost("/api/a")],
      ["patch", () => apiPatch("/api/b", { x: 1 })],
      ["delete", () => apiDelete("/api/c")],
    ];
    for (const [label, mutate] of mutations) {
      fetchMock.mockResolvedValueOnce(okResponse({ ok: true }));
      await mutate();
      fetchMock.mockResolvedValueOnce(okResponse({ v: label }));
      const fresh = await apiGetCached<{ v: string }>("/api/x");
      expect(fresh).toEqual({ v: label });
    }
  });

  it("keeps distinct URLs in distinct cache entries", async () => {
    fetchMock.mockResolvedValueOnce(okResponse({ v: "a" }));
    fetchMock.mockResolvedValueOnce(okResponse({ v: "b" }));
    await apiGetCached<{ v: string }>("/api/a");
    await apiGetCached<{ v: string }>("/api/b");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await apiGetCached<{ v: string }>("/api/a")).toEqual({ v: "a" });
    expect(await apiGetCached<{ v: string }>("/api/b")).toEqual({ v: "b" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
