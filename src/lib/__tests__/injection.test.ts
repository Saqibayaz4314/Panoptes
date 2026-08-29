/**
 * Mongo operator-injection regression tests — Mongo-free.
 *
 * The search paths (/api/search, /api/resources?q=, /api/audit-logs?q=)
 * interpolate user input through escapeRegExp() into a literal-match
 * RegExp. These tests pin that contract: operator-shaped payloads must be
 * treated as LITERAL strings, never as regex metacharacters or Mongo
 * operators.
 */

import { describe, expect, it } from "vitest";
import { escapeRegExp } from "@/lib/utils";

/** Mirrors how the search routes build their Mongo regex from `q`. */
function buildSearchRegex(q: string): RegExp {
  return new RegExp(escapeRegExp(q), "i");
}

const INJECTION_PAYLOADS = [
  '{"$gt":""}',
  '{"$ne":null}',
  '[$ne]',
  '{ "$regex": ".*" }',
  "$where",
  '{"$where":"sleep(5000)"}',
  ".*",
  "a+.*b?",
  "(unbalanced",
  "^end$anchor",
  "[\\]{1}",
];

describe("escapeRegExp (search injection defense)", () => {
  it("treats Mongo operator payloads as literal strings", () => {
    for (const payload of INJECTION_PAYLOADS) {
      const escaped = escapeRegExp(payload);

      // 1. The escaped form must NOT contain live metacharacters: every
      //    special char is backslash-escaped, so `new RegExp(escaped)`
      //    compiles to a literal matcher.
      expect(() => new RegExp(escaped)).not.toThrow();

      // 2. A literal match anchored on the escaped pattern matches ONLY
      //    the exact payload — proving $/./*/[]/{} are inert.
      const anchored = new RegExp(`^${escaped}$`, "i");
      expect(anchored.test(payload)).toBe(true);
    }
  });

  it('{"$gt":""} does NOT match everything (anchored equivalence)', () => {
    const payload = '{"$gt":""}';
    const anchored = new RegExp(`^${escapeRegExp(payload)}$`, "i");

    // If "$gt" leaked through as an operator/wildcard these would match.
    expect(anchored.test("")).toBe(false);
    expect(anchored.test("{}")).toBe(false);
    expect(anchored.test('{"a":1}')).toBe(false);
    expect(anchored.test("anything at all")).toBe(false);
  });

  it("[$ne] does NOT degenerate into a char-class wildcard", () => {
    const anchored = new RegExp(`^${escapeRegExp("[$ne]")}$`, "i");
    expect(anchored.test("x")).toBe(false); // bare "[..]" would match any char
    expect(anchored.test("[$ne]")).toBe(true);
  });

  it("dot/star payloads cannot become wildcards", () => {
    const re = buildSearchRegex(".*");
    // A wildcard would match "abc"; the escaped form matches only ".*".
    expect(re.test("abc")).toBe(false);
    expect(re.test("file.*txt")).toBe(true); // contains the literal ".*"
  });

  it("search-style partial matching still works for honest queries", () => {
    const re = buildSearchRegex("web-prod (1)");
    expect(re.test("vm: web-prod (1) us-east-1")).toBe(true);
    expect(re.test("web-prod 1")).toBe(false);
  });

  it("returns plain text unchanged", () => {
    expect(escapeRegExp("plain")).toBe("plain");
    expect(escapeRegExp("")).toBe("");
  });
});
