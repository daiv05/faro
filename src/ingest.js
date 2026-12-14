import { createBucketReader } from "./lib/bucket.js";
import { toRow } from "./lib/transform.js";

const INSERT_SQL = `INSERT OR IGNORE INTO requests (
  ray_id, ts, host, path, method, status, country, city, lat, lon, asn, ip, device, ua, referer,
  source, cache_status, security_action, waf_score, bot_verified_category, ttfb_ms, origin_ms,
  origin_status, edge_colo, bytes_out, raw
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

/**
 * @typedef {Object} IngestResult
 * @property {number} objects Bucket objects processed in this run.
 * @property {number} rows Request rows newly inserted.
 * @property {number} skipped Empty objects, unreadable objects, corrupt lines and non-request records ignored.
 */

/**
 * Returns the date folder of the day before the one a key belongs to.
 *
 * @param {string} key Object key beginning with a YYYYMMDD folder.
 * @returns {string} Previous day as YYYYMMDD.
 */
function previousDay(key) {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(4, 6));
  const d = Number(key.slice(6, 8));
  const prev = new Date(Date.UTC(y, m - 1, d - 1));
  return prev.toISOString().slice(0, 10).replaceAll("-", "");
}

/**
 * Collects the oldest unprocessed object keys, looking back one day before the newest processed key.
 *
 * @param {D1Database} db Database holding the ingested_objects table.
 * @param {import("./lib/bucket.js").BucketReader} reader Bucket reader.
 * @param {number} limit Maximum number of keys to return.
 * @returns {Promise<string[]>} Unprocessed keys in ascending order.
 */
async function pendingKeys(db, reader, limit) {
  const newest = (await db.prepare("SELECT MAX(key) AS key FROM ingested_objects").first())?.key;
  const startAfter = newest ? previousDay(newest) : undefined;
  const processed = new Set(
    startAfter
      ? (await db.prepare("SELECT key FROM ingested_objects WHERE key > ?").bind(startAfter).all()).results.map((r) => r.key)
      : [],
  );
  const pending = [];
  let cursor;
  do {
    const page = await reader.list(cursor, { startAfter });
    for (const key of page.keys) {
      if (!processed.has(key)) pending.push(key);
      if (pending.length >= limit) return pending;
    }
    cursor = page.cursor;
  } while (cursor);
  return pending;
}

/**
 * Decompresses a gzip stream and parses its NDJSON lines.
 *
 * @param {ReadableStream} body Gzip-compressed NDJSON body.
 * @returns {Promise<{ records: object[], corrupt: number }>} Parsed records and count of unparsable lines.
 * @throws {Error} When the body is not valid gzip.
 */
async function readRecords(body) {
  const text = await new Response(body.pipeThrough(new DecompressionStream("gzip"))).text();
  const records = [];
  let corrupt = 0;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      corrupt++;
    }
  }
  return { records, corrupt };
}

/**
 * Ingests unprocessed log objects from the bucket into D1, marking each object as processed atomically with its rows.
 *
 * @param {{ DB: D1Database, LOGS: R2Bucket }} env Worker environment.
 * @param {number} [maxObjects=100] Maximum objects to process in this run.
 * @returns {Promise<IngestResult>} Totals for this run.
 */
export async function ingestNewObjects(env, maxObjects = 100) {
  const reader = createBucketReader(env);
  const keys = await pendingKeys(env.DB, reader, maxObjects);
  const result = { objects: 0, rows: 0, skipped: 0 };
  for (const key of keys) {
    const body = await reader.get(key);
    if (!body) continue;
    let parsed;
    try {
      parsed = await readRecords(body);
    } catch {
      parsed = { records: [], corrupt: 1 };
    }
    const rows = parsed.records.map(toRow).filter(Boolean);
    const empty = parsed.records.length === 0 && parsed.corrupt === 0 ? 1 : 0;
    const statements = rows.map((row) => env.DB.prepare(INSERT_SQL).bind(...Object.values(row)));
    statements.push(env.DB.prepare("INSERT OR IGNORE INTO ingested_objects (key, processed_at) VALUES (?, ?)").bind(key, Date.now()));
    const outcome = await env.DB.batch(statements);
    result.rows += outcome.slice(0, rows.length).reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
    result.skipped += parsed.corrupt + empty + (parsed.records.length - rows.length);
    result.objects++;
  }
  return result;
}
