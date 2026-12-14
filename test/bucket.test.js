import { describe, expect, it } from "vitest";
import { createBucketReader } from "../src/lib/bucket.js";
import { fakeBucket } from "./helpers.js";

describe("createBucketReader", () => {
  it("lists keys sorted and excludes the probe prefix", async () => {
    const reader = createBucketReader({
      LOGS: fakeBucket({ "20261103/b.log.gz": "", "00010101/test.txt.gz": "", "20261102/a.log.gz": "" }),
    });
    const { keys, cursor } = await reader.list();
    expect(keys).toEqual(["20261102/a.log.gz", "20261103/b.log.gz"]);
    expect(cursor).toBeUndefined();
  });

  it("excludes keys that are not dated log objects", async () => {
    const reader = createBucketReader({
      LOGS: fakeBucket({
        "20261102/a.log.gz": "",
        "readme.txt": "",
        "latest/x": "",
        "99999999/x": "",
        "20261301/x": "",
        "21000101/x": "",
      }),
    });
    const { keys } = await reader.list();
    expect(keys).toEqual(["20261102/a.log.gz"]);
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
