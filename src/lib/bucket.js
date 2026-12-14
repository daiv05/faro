const DAY_MS = 86400000;

/**
 * Tells whether an object key belongs to a dated Logpush folder (`YYYYMMDD/...`) that is not in the future.
 *
 * @param {string} key Object key.
 * @param {number} [now=Date.now()] Reference time in epoch milliseconds.
 * @returns {boolean} True for log object keys.
 */
export function isLogKey(key, now = Date.now()) {
  const match = /^(\d{4})(\d{2})(\d{2})\//.exec(key);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = Date.UTC(year, month - 1, day);
  const valid = new Date(date).getUTCDate() === day && new Date(date).getUTCMonth() === month - 1;
  return valid && year >= 2000 && date <= now + DAY_MS;
}

/**
 * @typedef {Object} BucketReader
 * @property {(cursor?: string, options?: { startAfter?: string }) => Promise<{ keys: string[], cursor?: string }>} list
 * Lists one page of log object keys in ascending order, skipping anything that is not a dated log object.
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
      const keys = page.objects.map((o) => o.key).filter((k) => isLogKey(k));
      return { keys, cursor: page.truncated ? page.cursor : undefined };
    },
    async get(key) {
      const object = await env.LOGS.get(key);
      return object ? object.body : null;
    },
  };
}
