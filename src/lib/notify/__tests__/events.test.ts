import { describe, expect, it } from "vitest";
import { KNOWN_EVENTS, MAX_EVENT_SUBSCRIPTIONS, eventMatches, normalizeEventList } from "../events";

describe("normalizeEventList", () => {
  it("defaults to all events", () => {
    expect(normalizeEventList(undefined)).toEqual(["*"]);
    expect(normalizeEventList([])).toEqual(["*"]);
  });
  it("dedupes, trims, and collapses to * when present", () => {
    expect(normalizeEventList(["a", " a ", "b"])).toEqual(["a", "b"]);
    expect(normalizeEventList(["a", "*"])).toEqual(["*"]);
  });
  it("rejects junk", () => {
    expect(() => normalizeEventList("x")).toThrow();
    expect(() => normalizeEventList(["bad event!"])).toThrow(/Invalid event/);
    expect(() => normalizeEventList(Array.from({ length: MAX_EVENT_SUBSCRIPTIONS + 1 }, (_, i) => `e${i}`))).toThrow();
  });
  it("every catalogue event passes validation", () => {
    expect(() => normalizeEventList(KNOWN_EVENTS.map((e) => e.name))).not.toThrow();
  });
});

describe("eventMatches", () => {
  it("* matches everything", () => expect(eventMatches(["*"], "anything")).toBe(true));
  it("exact match", () => {
    expect(eventMatches(["anomaly.detected"], "anomaly.detected")).toBe(true);
    expect(eventMatches(["anomaly.detected"], "anomaly.other")).toBe(false);
  });
  it("prefix wildcard", () => {
    expect(eventMatches(["security.*"], "security.critical_finding")).toBe(true);
    expect(eventMatches(["action_request_*"], "action_request_failed")).toBe(true);
    expect(eventMatches(["security.*"], "sync.failed")).toBe(false);
  });
});
