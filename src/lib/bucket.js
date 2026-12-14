const PROBE_PREFIX = "00010101/";

/**
 * @typedef {Object} BucketReader
 * @property {(cursor?: string, options?: { startAfter?: string }) => Promise<{ keys: string[], cursor?: string }>} list
 * Lists one page of log object keys in ascending order, skipping the Logpush probe prefix.
 * @property {(key: string) => Promise<ReadableStream|null>} get
 * Returns the raw body stream of an object, or null when it does not exist.
 */

/**
 * Creates a reader over the log bucket bound as `env.LOGS`.
 *
 * @param {{ LOGS: R2Bucket }} env Worker environment with the LOGS binding.
 * @returns {BucketReader} Reader for listing and fetching log objects.
 */
export function createBucketReader(env) {
  return {
    async list(cursor, options = {}) {
      const page = await env.LOGS.list({ cursor, startAfter: options.startAfter });
      const keys = page.objects.map((o) => o.key).filter((k) => !k.startsWith(PROBE_PREFIX));
      return { keys, cursor: page.truncated ? page.cursor : undefined };
    },
    async get(key) {
      const object = await env.LOGS.get(key);
      return object ? object.body : null;
    },
  };
}
