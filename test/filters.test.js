import { describe, expect, it } from "vitest";
import { buildFilter } from "../src/lib/filters.js";
import { NOW } from "./helpers.js";

const DAY = 86400000;

describe("buildFilter", () => {
  it("defaults to the last 7 days", () => {
    const f = buildFilter(new URLSearchParams(), NOW);
    expect(f.binds).toEqual([NOW - 7 * DAY, NOW]);
    expect(f.where).toBe("ts >= ? AND ts <= ? AND o2o = 0");
  });

  it("includes O2O hop rows only when hops=all", () => {
    expect(buildFilter(new URLSearchParams({ hops: "all" }), NOW).where).toBe("ts >= ? AND ts <= ?");
  });

  it("keeps hostile text only in binds", () => {
    const f = buildFilter(new URLSearchParams({ host: "a'; DROP TABLE requests;--" }), NOW);
    expect(f.where).not.toContain("DROP");
    expect(f.binds).toContain("a'; DROP TABLE requests;--");
    expect(f.where).toContain("host = ?");
  });

  it("clips ranges longer than 90 days", () => {
    const f = buildFilter(new URLSearchParams({ from: String(NOW - 400 * DAY), to: String(NOW) }), NOW);
    expect(f.binds[0]).toBe(NOW - 90 * DAY);
    expect(f.binds[1]).toBe(NOW);
  });

  it("accepts ISO dates and ignores invalid ones", () => {
    const f = buildFilter(new URLSearchParams({ from: "2026-11-01T00:00:00Z", to: "garbage" }), NOW);
    expect(f.binds).toEqual([Date.parse("2026-11-01T00:00:00Z"), NOW]);
  });

  it("supports status classes and exact statuses", () => {
    const cls = buildFilter(new URLSearchParams({ status: "5xx" }), NOW);
    expect(cls.where).toContain("status >= ? AND status < ?");
    expect(cls.binds.slice(-2)).toEqual([500, 600]);
    const exact = buildFilter(new URLSearchParams({ status: "404" }), NOW);
    expect(exact.where).toContain("status = ?");
    expect(exact.binds.at(-1)).toBe(404);
  });

  it("maps cache, action, source and country filters to columns", () => {
    const f = buildFilter(new URLSearchParams({ cache: "hit", action: "block", source: "eyeball", country: "sv" }), NOW);
    for (const col of ["cache_status = ?", "security_action = ?", "source = ?", "country = ?"]) {
      expect(f.where).toContain(col);
    }
  });
});
