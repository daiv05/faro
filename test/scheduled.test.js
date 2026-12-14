import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import worker from "../src/index.js";
import { fakeBucket, gzip, record } from "./helpers.js";

describe("scheduled handler", () => {
  it("ingests new bucket objects into the database", async () => {
    await env.DB.batch([env.DB.prepare("DELETE FROM requests"), env.DB.prepare("DELETE FROM ingested_objects")]);
    const waits = [];
    const e = {
      DB: env.DB,
      LOGS: fakeBucket({ "20261102/a.log.gz": await gzip(JSON.stringify(record("sched-1")) + "\n") }),
    };
    await worker.scheduled({}, e, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    const count = (await env.DB.prepare("SELECT COUNT(*) AS n FROM requests").first()).n;
    expect(count).toBe(1);
  });
});
