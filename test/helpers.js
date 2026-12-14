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
