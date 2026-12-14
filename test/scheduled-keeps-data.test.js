import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import worker from "../src/index.js";
import { fakeBucket, record, seedRequests } from "./helpers.js";

describe("scheduled handler data retention", () => {
  it("never deletes stored requests, however old", async () => {
    await seedRequests(env.DB, [record("ancient", { EdgeStartTimestamp: "2020-01-01T00:00:00Z" })]);
    const waits = [];
    await worker.scheduled({}, { DB: env.DB, LOGS: fakeBucket({}) }, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM requests WHERE ray_id = 'ancient'").first()).n;
    expect(n).toBe(1);
  });
});
