/**
 * Builds an in-memory stand-in for an R2 bucket binding.
 *
 * @param {Record<string, string|Uint8Array>} files Object keys mapped to their bodies.
 * @param {number} pageSize Objects returned per list call.
 * @returns {R2Bucket} Minimal bucket implementing list and get.
 */
export function fakeBucket(files, pageSize = 1000) {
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

/**
 * Compresses text with gzip.
 *
 * @param {string} text Text to compress.
 * @returns {Promise<Uint8Array>} Gzip bytes.
 */
export async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Builds a minimal Logpush HTTP request record.
 *
 * @param {string} rayId Unique ray identifier.
 * @param {Record<string, unknown>} overrides Fields to override.
 * @returns {Record<string, unknown>} Log record.
 */
export function record(rayId, overrides = {}) {
  return {
    RayID: rayId,
    EdgeStartTimestamp: "2026-11-02T05:37:06Z",
    ClientRequestHost: "cv.deras.dev",
    EdgeResponseStatus: 200,
    ...overrides,
  };
}

/**
 * Replaces the contents of the requests table with the given records.
 *
 * @param {D1Database} db Test database.
 * @param {Record<string, unknown>[]} records Log records to insert.
 * @returns {Promise<void>}
 */
export async function seedRequests(db, records) {
  const { toRow } = await import("../src/lib/transform.js");
  const { prepareInsert } = await import("../src/lib/store.js");
  await db.prepare("DELETE FROM requests").run();
  await db.batch(records.map((r) => prepareInsert(db, toRow(r))));
}

export const NOW = Date.parse("2026-11-10T12:00:00Z");

/**
 * Standard dataset: five requests in the last 7 days and one 20 days old.
 *
 * @returns {Record<string, unknown>[]} Log records.
 */
export function standardRecords() {
  const t = (offsetMin) => new Date(NOW - offsetMin * 60000).toISOString().replace(".000Z", "Z");
  return [
    record("n1", { EdgeStartTimestamp: t(10), ClientRequestHost: "cv.deras.dev", EdgeResponseStatus: 200, CacheCacheStatus: "hit", ClientIP: "1.1.1.1", ClientCountry: "sv" }),
    record("n2", { EdgeStartTimestamp: t(20), ClientRequestHost: "cv.deras.dev", EdgeResponseStatus: 200, CacheCacheStatus: "miss", ClientIP: "1.1.1.1", ClientCountry: "sv" }),
    record("n3", { EdgeStartTimestamp: t(30), ClientRequestHost: "cv.deras.dev", EdgeResponseStatus: 404, CacheCacheStatus: "dynamic", ClientIP: "2.2.2.2", ClientCountry: "de" }),
    record("n4", { EdgeStartTimestamp: t(40), ClientRequestHost: "guia.deras.dev", EdgeResponseStatus: 504, CacheCacheStatus: "dynamic", ClientIP: "2.2.2.2", ClientCountry: "de" }),
    record("n5", { EdgeStartTimestamp: t(50), ClientRequestHost: "guia.deras.dev", EdgeResponseStatus: 403, CacheCacheStatus: "dynamic", ClientIP: "3.3.3.3", ClientCountry: "us", SecurityAction: "block" }),
    record("old", { EdgeStartTimestamp: t(60 * 24 * 20), ClientRequestHost: "sf.deras.dev", EdgeResponseStatus: 200, ClientIP: "4.4.4.4", ClientCountry: "fr" }),
  ];
}
