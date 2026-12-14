import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { ingestNewObjects } from "../src/ingest.js";
import { fakeBucket, gzip, record } from "./helpers.js";

/**
 * Serializes records as NDJSON.
 *
 * @param {object[]} records Records to serialize.
 * @returns {string} NDJSON text.
 */
const ndjson = (records) => records.map((r) => JSON.stringify(r)).join("\n") + "\n";

/**
 * Counts rows in the requests table.
 *
 * @returns {Promise<number>} Row count.
 */
async function countRows() {
  return (await env.DB.prepare("SELECT COUNT(*) AS n FROM requests").first()).n;
}

/**
 * Builds the test environment with a fake bucket and the real test database.
 *
 * @param {Record<string, string|Uint8Array>} files Bucket contents.
 * @returns {object} Environment for ingestNewObjects.
 */
const withBucket = (files) => ({ DB: env.DB, LOGS: fakeBucket(files) });

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM requests"), env.DB.prepare("DELETE FROM ingested_objects")]);
});

describe("ingestNewObjects", () => {
  it("inserts rows and registers every object key", async () => {
    const e = withBucket({
      "20261102/a.log.gz": await gzip(ndjson([record("r1"), record("r2")])),
      "20261102/b.log.gz": await gzip(ndjson([record("r3")])),
      "20261103/c.log.gz": await gzip(ndjson([record("r4")])),
    });
    const result = await ingestNewObjects(e);
    expect(result).toEqual({ objects: 3, rows: 4, skipped: 0 });
    expect(await countRows()).toBe(4);
    const keys = (await env.DB.prepare("SELECT key FROM ingested_objects ORDER BY key").all()).results;
    expect(keys.map((k) => k.key)).toEqual(["20261102/a.log.gz", "20261102/b.log.gz", "20261103/c.log.gz"]);
  });

  it("does nothing on a second run over the same bucket", async () => {
    const e = withBucket({ "20261102/a.log.gz": await gzip(ndjson([record("r1")])) });
    await ingestNewObjects(e);
    const second = await ingestNewObjects(e);
    expect(second).toEqual({ objects: 0, rows: 0, skipped: 0 });
    expect(await countRows()).toBe(1);
  });

  it("does not duplicate rows when two runs overlap", async () => {
    const e = withBucket({ "20261102/a.log.gz": await gzip(ndjson([record("r1"), record("r2")])) });
    await Promise.all([ingestNewObjects(e), ingestNewObjects(e)]);
    expect(await countRows()).toBe(2);
  });

  it("keeps both legs of a ray that crossed two zones", async () => {
    const e = withBucket({
      "20261102/a.log.gz": await gzip(
        ndjson([record("r1", { ZoneName: "deras.dev" }), record("r1", { ZoneName: "x.pages.dev", EdgeCFConnectingO2O: true })]),
      ),
    });
    await ingestNewObjects(e);
    expect(await countRows()).toBe(2);
  });

  it("skips empty objects, probe records and corrupt lines without stopping the batch", async () => {
    const e = withBucket({
      "20261102/a.log.gz": await gzip(""),
      "20261102/b.log.gz": await gzip('{"content":"test"}\n'),
      "20261102/c.log.gz": await gzip(JSON.stringify(record("r1")) + "\n{broken\n" + JSON.stringify(record("r2")) + "\n"),
      "20261102/d.log.gz": new Uint8Array([1, 2, 3]),
    });
    const result = await ingestNewObjects(e);
    expect(result.rows).toBe(2);
    expect(result.skipped).toBe(4);
    expect(await countRows()).toBe(2);
  });

  it("processes at most maxObjects per run, oldest first", async () => {
    const e = withBucket({
      "20261102/a.log.gz": await gzip(ndjson([record("r1")])),
      "20261102/b.log.gz": await gzip(ndjson([record("r2")])),
      "20261103/c.log.gz": await gzip(ndjson([record("r3")])),
    });
    expect((await ingestNewObjects(e, 2)).objects).toBe(2);
    expect(await countRows()).toBe(2);
    expect((await ingestNewObjects(e, 2)).objects).toBe(1);
    expect(await countRows()).toBe(3);
  });
});
