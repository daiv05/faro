import { describe, expect, it } from "vitest";
import { createBucketReader } from "../src/lib/bucket.js";

/**
 * Builds an in-memory stand-in for an R2 bucket binding.
 *
 * @param {Record<string, string>} files Object keys mapped to their bodies.
 * @param {number} pageSize Objects returned per list call.
 * @returns {R2Bucket} Minimal bucket implementing list and get.
 */
function fakeBucket(files, pageSize = 1000) {
  const keys = Object.keys(files).sort();
  return {
    async list({ cursor, startAfter, limit } = {}) {
      let start = cursor ? Number(cursor) : 0;
      let pool = keys;
      if (startAfter) pool = keys.filter((k) => k > startAfter);
      const size = Math.min(limit ?? pageSize, pageSize);
      const page = pool.slice(start, start + size);
      const truncated = start + size < pool.length;
      return { objects: page.map((key) => ({ key })), truncated, cursor: truncated ? String(start + size) : undefined };
    },
    async get(key) {
      return key in files ? { body: new Response(files[key]).body } : null;
    },
  };
}

describe("createBucketReader", () => {
  it("lists keys sorted and excludes the probe prefix", async () => {
    const reader = createBucketReader({
      LOGS: fakeBucket({ "20261103/b.log.gz": "", "00010101/test.txt.gz": "", "20261102/a.log.gz": "" }),
    });
    const { keys, cursor } = await reader.list();
    expect(keys).toEqual(["20261102/a.log.gz", "20261103/b.log.gz"]);
    expect(cursor).toBeUndefined();
  });

  it("returns a cursor while the listing is truncated and resumes from it", async () => {
    const reader = createBucketReader({
      LOGS: fakeBucket({ "20261102/a": "", "20261102/b": "", "20261102/c": "" }, 2),
    });
    const first = await reader.list();
    expect(first.keys).toEqual(["20261102/a", "20261102/b"]);
    const second = await reader.list(first.cursor);
    expect(second.keys).toEqual(["20261102/c"]);
  });

  it("lists only keys after startAfter", async () => {
    const reader = createBucketReader({ LOGS: fakeBucket({ "20261102/a": "", "20261103/b": "" }) });
    const { keys } = await reader.list(undefined, { startAfter: "20261102/a" });
    expect(keys).toEqual(["20261103/b"]);
  });

  it("returns the body stream for an existing key and null otherwise", async () => {
    const reader = createBucketReader({ LOGS: fakeBucket({ "20261102/a": "hello" }) });
    const stream = await reader.get("20261102/a");
    expect(await new Response(stream).text()).toBe("hello");
    expect(await reader.get("missing")).toBeNull();
  });
});
