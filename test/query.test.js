import { describe, expect, it } from "vitest";
import { timeWindow } from "../public/lib/query.js";

const DAY = 86400000;
const NOW = Date.parse("2026-11-10T12:00:00Z");

describe("timeWindow", () => {
  it("uses the preset span ending now", () => {
    expect(timeWindow(new URLSearchParams({ range: "24h" }), NOW)).toEqual({ from: NOW - DAY, to: NOW });
  });

  it("accepts a valid custom range", () => {
    const q = new URLSearchParams({ range: "custom", from: String(NOW - 2 * DAY), to: String(NOW - DAY) });
    expect(timeWindow(q, NOW)).toEqual({ from: NOW - 2 * DAY, to: NOW - DAY });
  });

  it("clips a custom range longer than 90 days", () => {
    const q = new URLSearchParams({ range: "custom", from: "0", to: String(NOW) });
    expect(timeWindow(q, NOW)).toEqual({ from: NOW - 90 * DAY, to: NOW });
  });

  it("falls back to the default range for a huge or invalid window", () => {
    const huge = new URLSearchParams({ range: "custom", from: "0", to: "9000000000000000" });
    expect(timeWindow(huge, NOW)).toEqual({ from: NOW - 7 * DAY, to: NOW });
    const bad = new URLSearchParams({ range: "custom", from: "x", to: "y" });
    expect(timeWindow(bad, NOW)).toEqual({ from: NOW - 7 * DAY, to: NOW });
  });
});
