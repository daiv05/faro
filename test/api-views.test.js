import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { performance } from "../src/api/performance.js";
import { security } from "../src/api/security.js";
import { traffic } from "../src/api/traffic.js";
import { NOW, record, seedRequests } from "./helpers.js";

const t = (min) => new Date(NOW - min * 60000).toISOString().replace(".000Z", "Z");

/**
 * Builds a request record with sensible defaults for these view tests.
 *
 * @param {string} id Ray id.
 * @param {number} min Minutes before NOW.
 * @param {Record<string, unknown>} extra Fields to override.
 * @returns {Record<string, unknown>} Log record.
 */
const rec = (id, min, extra) =>
  record(id, { EdgeStartTimestamp: t(min), ClientRequestPath: "/", ClientDeviceType: "desktop", ...extra });

const dataset = () => [
  rec("A", 1, { ClientRequestHost: "cv.deras.dev", ClientCountry: "sv", ClientRequestReferer: "https://google.com/", EdgeTimeToFirstByteMs: 10, OriginResponseDurationMs: 100, WAFAttackScore: 87, ClientIP: "9.9.9.1", ClientASN: 1, ClientLatitude: "13.7", ClientLongitude: "-89.2", CacheCacheStatus: "hit" }),
  rec("B", 2, { ClientRequestHost: "cv.deras.dev", ClientCountry: "sv", ClientRequestReferer: "https://google.com/", EdgeTimeToFirstByteMs: 20, OriginResponseDurationMs: 200, WAFAttackScore: 90, ClientIP: "9.9.9.1", ClientASN: 1, ClientLatitude: "13.7", ClientLongitude: "-89.2", CacheCacheStatus: "miss" }),
  rec("C", 3, { ClientRequestHost: "cv.deras.dev", ClientRequestPath: "/x", EdgeResponseStatus: 404, ClientCountry: "de", ClientDeviceType: "mobile", EdgeTimeToFirstByteMs: 30, OriginResponseDurationMs: 0, WAFAttackScore: 10, ClientIP: "9.9.9.2", ClientASN: 2, CacheCacheStatus: "dynamic" }),
  rec("D", 4, { ClientRequestHost: "guia.deras.dev", ClientRequestPath: "/x", EdgeResponseStatus: 504, ClientCountry: "de", ClientDeviceType: "mobile", EdgeTimeToFirstByteMs: 40, OriginResponseDurationMs: 0, WAFAttackScore: 5, ClientIP: "9.9.9.2", ClientASN: 2, SecurityAction: "block", SecurityRuleDescription: "Bad bot", CacheCacheStatus: "dynamic" }),
  rec("E", 5, { ClientRequestHost: "guia.deras.dev", ClientRequestPath: "/robots.txt", EdgeResponseStatus: 404, ClientCountry: "us", EdgeTimeToFirstByteMs: 50, OriginResponseDurationMs: 0, WAFAttackScore: 100, ClientIP: "9.9.9.3", ClientASN: 3, VerifiedBotCategory: "Search Engine Crawler", CacheCacheStatus: "dynamic" }),
  rec("G", 6, { ClientRequestHost: "guia.deras.dev", ClientRequestPath: "/x", EdgeResponseStatus: 504, ClientCountry: "de", ClientDeviceType: "mobile", EdgeTimeToFirstByteMs: 40, OriginResponseDurationMs: 0, WAFAttackScore: 5, ClientIP: "9.9.9.2", ClientASN: 2, CacheCacheStatus: "dynamic" }),
];

const none = () => new URLSearchParams();

beforeEach(async () => {
  await seedRequests(env.DB, dataset());
});

describe("traffic", () => {
  it("ranks paths, referrers, devices and countries", async () => {
    const data = await traffic(env, none(), NOW);
    expect(data.topPaths[0]).toEqual({ path: "/x", requests: 3 });
    expect(data.topReferers).toEqual([{ referer: "https://google.com/", requests: 2 }]);
    expect(Object.fromEntries(data.devices.map((d) => [d.device, d.requests]))).toEqual({ desktop: 3, mobile: 3 });
    expect(data.countries[0]).toEqual({ country: "de", requests: 3 });
  });

  it("groups located requests into map points and ignores unlocated ones", async () => {
    const data = await traffic(env, none(), NOW);
    expect(data.points).toEqual([{ lat: 13.7, lon: -89.2, count: 2 }]);
  });
});

describe("security", () => {
  it("lists blocks with their rule description", async () => {
    const data = await security(env, none(), NOW);
    expect(data.blocks).toHaveLength(1);
    expect(data.blocks[0]).toMatchObject({ host: "guia.deras.dev", path: "/x", ip: "9.9.9.2", rule: "Bad bot" });
  });

  it("groups WAF scores into five buckets of twenty", async () => {
    const data = await security(env, none(), NOW);
    expect(data.wafBuckets.map((b) => b.count)).toEqual([3, 0, 0, 0, 3]);
    expect(data.wafBuckets[0]).toMatchObject({ from: 0, to: 19 });
    expect(data.wafBuckets[4]).toMatchObject({ from: 80, to: 100 });
  });

  it("reports verified bots, top IPs and top ASNs", async () => {
    const data = await security(env, none(), NOW);
    expect(data.verifiedBots).toEqual([{ category: "Search Engine Crawler", requests: 1 }]);
    expect(data.topIps[0]).toMatchObject({ ip: "9.9.9.2", requests: 3 });
    expect(data.topAsns[0]).toEqual({ asn: 2, requests: 3 });
  });

  it("respects the country filter for top IPs", async () => {
    const data = await security(env, new URLSearchParams({ country: "sv" }), NOW);
    expect(data.topIps).toEqual([{ ip: "9.9.9.1", requests: 2, country: "sv" }]);
  });
});

describe("performance", () => {
  it("counts cache statuses", async () => {
    const data = await performance(env, none(), NOW);
    expect(Object.fromEntries(data.cacheStatus.map((c) => [c.status, c.requests]))).toEqual({ dynamic: 4, hit: 1, miss: 1 });
  });

  it("computes TTFB percentiles by nearest rank", async () => {
    const data = await performance(env, none(), NOW);
    expect(data.ttfbP50).toBe(30);
    expect(data.ttfbP95).toBe(50);
  });

  it("ignores null origin timings in the average", async () => {
    const data = await performance(env, none(), NOW);
    expect(data.originMsAvg).toBe(150);
  });

  it("returns a null average when no origin timing exists", async () => {
    const data = await performance(env, new URLSearchParams({ country: "us" }), NOW);
    expect(data.originMsAvg).toBeNull();
    expect(data.ttfbP50).toBe(50);
  });

  it("groups errors by status, host and path ordered by count", async () => {
    const data = await performance(env, none(), NOW);
    expect(data.errors).toHaveLength(3);
    expect(data.errors[0]).toEqual({ status: 504, host: "guia.deras.dev", path: "/x", count: 2 });
  });
});
