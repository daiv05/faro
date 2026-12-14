import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import worker from "../src/index.js";
import { requestDetail, requests } from "../src/api/requests.js";
import { NOW, record, seedRequests } from "./helpers.js";

const t = (min) => new Date(NOW - min * 60000).toISOString().replace(".000Z", "Z");

beforeEach(async () => {
  await seedRequests(env.DB, [
    record("r1", { EdgeStartTimestamp: t(5), ClientRequestHost: "cv.deras.dev", ClientRequestPath: "/a", ClientIP: "1.1.1.1" }),
    record("r2", { EdgeStartTimestamp: t(5), ClientRequestHost: "cv.deras.dev", ClientRequestPath: "/b", ClientIP: "2.2.2.2" }),
    record("r3", { EdgeStartTimestamp: t(5), ClientRequestHost: "cv.deras.dev", ClientRequestPath: "/c_d", ClientIP: "1.1.1.1" }),
    record("r4", { EdgeStartTimestamp: t(5), ClientRequestHost: "guia.deras.dev", ClientRequestPath: "/axd", ClientIP: "3.3.3.3" }),
    record("r5", { EdgeStartTimestamp: t(1), ClientRequestHost: "guia.deras.dev", ClientRequestPath: "/e", ClientIP: "3.3.3.3" }),
  ]);
});

/**
 * Walks every page of the explorer endpoint.
 *
 * @param {URLSearchParams} params Base parameters.
 * @returns {Promise<string[]>} Ray ids in the order they were returned.
 */
async function walk(params) {
  const ids = [];
  let cursor;
  do {
    const p = new URLSearchParams(params);
    if (cursor) p.set("cursor", cursor);
    const page = await requests(env, p, NOW);
    ids.push(...page.rows.map((r) => r.ray_id));
    cursor = page.nextCursor;
  } while (cursor);
  return ids;
}

describe("requests", () => {
  it("pages by cursor without repeating or losing rows, newest first", async () => {
    const ids = await walk(new URLSearchParams({ limit: "2" }));
    expect(ids).toEqual(["r5", "r4", "r3", "r2", "r1"]);
  });

  it("omits the raw payload from list rows", async () => {
    const page = await requests(env, new URLSearchParams(), NOW);
    expect(page.rows[0]).not.toHaveProperty("raw");
    expect(page.nextCursor).toBeUndefined();
  });

  it("clips limit to 200", async () => {
    const many = Array.from({ length: 205 }, (_, i) => record(`m${i}`, { EdgeStartTimestamp: t(10 + i % 50) }));
    await seedRequests(env.DB, many);
    const page = await requests(env, new URLSearchParams({ limit: "5000" }), NOW);
    expect(page.rows).toHaveLength(200);
    expect(page.nextCursor).toBeDefined();
  });

  it("applies the shared filters", async () => {
    const ids = await walk(new URLSearchParams({ host: "guia.deras.dev" }));
    expect(ids).toEqual(["r5", "r4"]);
  });

  it("searches by ip or by path substring, treating wildcards literally", async () => {
    expect(await walk(new URLSearchParams({ q: "1.1.1.1" }))).toEqual(["r3", "r1"]);
    expect(await walk(new URLSearchParams({ q: "/a" }))).toEqual(["r4", "r1"]);
    expect(await walk(new URLSearchParams({ q: "_" }))).toEqual(["r3"]);
    expect(await walk(new URLSearchParams({ q: "%" }))).toEqual([]);
  });

  it("hides O2O hop rows unless hops=all and pages through duplicated ray ids", async () => {
    await seedRequests(env.DB, [
      record("d1", { EdgeStartTimestamp: t(5), ZoneName: "deras.dev" }),
      record("d1", { EdgeStartTimestamp: t(5), ZoneName: "x.pages.dev", EdgeCFConnectingO2O: true }),
      record("d2", { EdgeStartTimestamp: t(6), ZoneName: "deras.dev" }),
    ]);
    expect(await walk(new URLSearchParams({ limit: "1" }))).toEqual(["d1", "d2"]);
    expect(await walk(new URLSearchParams({ limit: "1", hops: "all" }))).toEqual(["d1", "d1", "d2"]);
  });

  it("ignores a malformed cursor and starts from the newest row", async () => {
    const page = await requests(env, new URLSearchParams({ cursor: "garbage" }), NOW);
    expect(page.rows[0].ray_id).toBe("r5");
  });
});

describe("requestDetail", () => {
  it("returns the parsed original record", async () => {
    const detail = await requestDetail(env, "r2");
    expect(detail.RayID).toBe("r2");
    expect(detail.ClientRequestPath).toBe("/b");
  });

  it("selects the zone leg when zone is given", async () => {
    await seedRequests(env.DB, [
      record("d1", { ZoneName: "deras.dev", ClientRequestPath: "/first" }),
      record("d1", { ZoneName: "x.pages.dev", EdgeCFConnectingO2O: true, ClientRequestPath: "/hop" }),
    ]);
    expect((await requestDetail(env, "d1")).ClientRequestPath).toBe("/first");
    expect((await requestDetail(env, "d1", "x.pages.dev")).ClientRequestPath).toBe("/hop");
  });

  it("returns null for an unknown ray id", async () => {
    expect(await requestDetail(env, "nope")).toBeNull();
  });

  it("is served at /api/requests/:rayId with 404 for unknown ids", async () => {
    const ok = await worker.fetch(new Request("https://x.test/api/requests/r2"), env);
    expect(ok.status).toBe(200);
    expect((await ok.json()).RayID).toBe("r2");
    const missing = await worker.fetch(new Request("https://x.test/api/requests/nope"), env);
    expect(missing.status).toBe(404);
  });
});
