import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import worker from "../src/index.js";
import { pruneOldRequests } from "../src/retention.js";
import { fakeBucket, NOW, record, seedRequests } from "./helpers.js";

const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");

beforeEach(async () => {
  await seedRequests(env.DB, [
    record("recent", { EdgeStartTimestamp: iso(NOW - 10 * DAY) }),
    record("edge", { EdgeStartTimestamp: iso(NOW - 89 * DAY) }),
    record("old", { EdgeStartTimestamp: iso(NOW - 91 * DAY) }),
  ]);
});

describe("pruneOldRequests", () => {
  it("deletes requests older than 90 days and keeps the rest", async () => {
    const deleted = await pruneOldRequests(env.DB, NOW);
    expect(deleted).toBe(1);
    const ids = (await env.DB.prepare("SELECT ray_id FROM requests ORDER BY ray_id").all()).results.map((r) => r.ray_id);
    expect(ids).toEqual(["edge", "recent"]);
  });

  it("runs after ingestion on every scheduled trigger", async () => {
    const waits = [];
    await worker.scheduled({}, { DB: env.DB, LOGS: fakeBucket({}) }, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM requests WHERE ray_id = 'old'").first()).n;
    expect(n).toBe(0);
  });
});
