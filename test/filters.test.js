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

const cond = (...c) => {
  const p = new URLSearchParams();
  for (const x of c) p.append("f", x);
  return buildFilter(p, NOW);
};

describe("buildFilter conditions", () => {
  it("combines several inclusions of one field with OR", () => {
    const f = cond("host:eq:a.dev", "host:eq:b.dev");
    expect(f.where).toContain("(host = ? OR host = ?)");
    expect(f.binds.slice(-2)).toEqual(["a.dev", "b.dev"]);
  });

  it("excludes with not-equals and keeps rows where the column is null", () => {
    const f = cond("country:neq:sv");
    expect(f.where).toContain("(country IS NULL OR country <> ?)");
    expect(f.binds.at(-1)).toBe("sv");
  });

  it("ANDs several exclusions of one field", () => {
    const f = cond("country:neq:sv", "country:neq:de");
    expect(f.where).toContain("(country IS NULL OR country <> ?) AND (country IS NULL OR country <> ?)");
  });

  it("supports contains and not-contains with escaped wildcards", () => {
    const has = cond("path:has:100%_");
    expect(has.where).toContain("path LIKE ? ESCAPE '\\'");
    expect(has.binds.at(-1)).toBe("%100\\%\\_%");
    const not = cond("path:nhas:/api");
    expect(not.where).toContain("(path IS NULL OR path NOT LIKE ? ESCAPE '\\')");
  });

  it("keeps colons inside the value", () => {
    expect(cond("ip:eq:2a06:98c0::103").binds.at(-1)).toBe("2a06:98c0::103");
  });

  it("handles status classes and exact codes in both directions", () => {
    expect(cond("status:eq:5xx").where).toContain("(status >= ? AND status < ?)");
    expect(cond("status:neq:5xx").where).toContain("(status IS NULL OR NOT (status >= ? AND status < ?))");
    expect(cond("status:neq:404").where).toContain("(status IS NULL OR status <> ?)");
  });

  it("ignores unknown fields, unknown operators, bad numerics and contains on numeric columns", () => {
    const base = buildFilter(new URLSearchParams(), NOW).where;
    for (const bad of ["secret:eq:x", "host:like:x", "asn:eq:abc", "asn:has:1", "status:has:5", "host:eq:", "nocolons"]) {
      expect(cond(bad).where).toBe(base);
    }
  });

  it("never interpolates values and caps the number of conditions at 20", () => {
    const f = cond("host:eq:a'; DROP TABLE requests;--");
    expect(f.where).not.toContain("DROP");
    const many = cond(...Array.from({ length: 30 }, (_, i) => `host:neq:h${i}`));
    expect(many.binds.length).toBe(2 + 20);
  });
});
