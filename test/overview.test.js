import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { overview } from "../src/api/overview.js";
import worker from "../src/index.js";
import { NOW, seedRequests, standardRecords } from "./helpers.js";

beforeEach(async () => {
  await seedRequests(env.DB, standardRecords());
});

describe("overview", () => {
  it("computes totals for the default range", async () => {
    const data = await overview(env, new URLSearchParams(), NOW);
    expect(data.totals).toEqual({
      requests: 5,
      errors5xx: 1,
      errors4xx: 2,
      blocked: 1,
      cacheHitRatio: 0.5,
      uniqueIps: 3,
    });
  });

  it("respects the host filter", async () => {
    const data = await overview(env, new URLSearchParams({ host: "cv.deras.dev" }), NOW);
    expect(data.totals.requests).toBe(3);
    expect(data.byHost).toEqual([{ host: "cv.deras.dev", requests: 3 }]);
  });

  it("returns a timeline whose status classes add up to the total", async () => {
    const data = await overview(env, new URLSearchParams(), NOW);
    const sum = data.timeline.reduce((acc, p) => acc + p.s2xx + p.s3xx + p.s4xx + p.s5xx, 0);
    expect(sum).toBe(5);
    expect(data.bucketMs).toBe(3600000);
    expect(data.timeline.every((p) => p.bucket % data.bucketMs === 0)).toBe(true);
  });

  it("returns a null cache ratio when nothing is cacheable", async () => {
    const data = await overview(env, new URLSearchParams({ host: "guia.deras.dev" }), NOW);
    expect(data.totals.cacheHitRatio).toBeNull();
  });

  it("is served at /api/overview as JSON", async () => {
    const res = await worker.fetch(new Request(`https://x.test/api/overview?host=cv.deras.dev&from=${NOW - 86400000}&to=${NOW}`), env);
    expect(res.status).toBe(200);
    expect((await res.json()).totals.requests).toBe(3);
  });
});

describe("overview with conditions", () => {
  it("excludes a host through an f condition", async () => {
    const params = new URLSearchParams();
    params.append("f", "host:neq:cv.deras.dev");
    const data = await overview(env, params, NOW);
    expect(data.totals.requests).toBe(2);
    expect(data.byHost).toEqual([{ host: "guia.deras.dev", requests: 2 }]);
  });
});
