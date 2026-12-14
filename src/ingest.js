import { createBucketReader } from "./lib/bucket.js";
import { prepareInsert } from "./lib/store.js";
import { toRow } from "./lib/transform.js";

/**
 * @typedef {Object} IngestResult
 * @property {number} objects Bucket objects processed in this run.
 * @property {number} rows Request rows newly inserted.
 * @property {number} skipped Empty objects, invalid gzip objects, corrupt lines and non-request records ignored.
 * @property {number} failed Objects that could not be read or stored and will be retried on the next run.
 */

const LOOKBACK_DAYS = 3;
const INSERT_CHUNK = 200;

/**
 * Returns the date folder several days before the one a key belongs to.
 *
 * @param {string} key Object key beginning with a valid YYYYMMDD folder.
 * @param {number} days Days to go back.
 * @returns {string} Earlier day as YYYYMMDD.
 */
function daysBefore(key, days) {
  const y = Number(key.slice(0, 4));
  const m = Number(key.slice(4, 6));
  const d = Number(key.slice(6, 8));
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10).replaceAll("-", "");
}

/**
 * Collects the oldest unprocessed object keys, looking back three days before the newest processed key.
 *
 * @param {D1Database} db Database holding the ingested_objects table.
 * @param {import("./lib/bucket.js").BucketReader} reader Bucket reader.
 * @param {number} limit Maximum number of keys to return.
 * @returns {Promise<string[]>} Unprocessed keys in ascending order.
 */
async function pendingKeys(db, reader, limit) {
  const newest = (await db.prepare("SELECT MAX(key) AS key FROM ingested_objects").first())?.key;
  const startAfter = newest ? daysBefore(newest, LOOKBACK_DAYS) : undefined;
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
 * @throws {Error} When the stream fails for a reason other than invalid gzip data.
 */
async function readRecords(body) {
  let text;
  try {
    text = await new Response(body.pipeThrough(new DecompressionStream("gzip"))).text();
  } catch (error) {
    if (error instanceof TypeError) return { records: [], corrupt: 1 };
    throw error;
  }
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
 * Stores the rows of one object in chunks and marks the object as processed in the last chunk.
 *
 * @param {D1Database} db Database.
 * @param {string} key Object key.
 * @param {import("./lib/transform.js").RequestRow[]} rows Rows to insert.
 * @returns {Promise<number>} Rows newly inserted.
 */
async function storeObject(db, key, rows) {
  const statements = rows.map((row) => prepareInsert(db, row));
  const chunks = [];
  for (let i = 0; i < statements.length; i += INSERT_CHUNK) chunks.push(statements.slice(i, i + INSERT_CHUNK));
  if (!chunks.length) chunks.push([]);
  chunks.at(-1).push(db.prepare("INSERT OR IGNORE INTO ingested_objects (key, processed_at) VALUES (?, ?)").bind(key, Date.now()));
  let inserted = 0;
  for (const [index, chunk] of chunks.entries()) {
    const outcome = await db.batch(chunk);
    const rowOutcomes = index === chunks.length - 1 ? outcome.slice(0, -1) : outcome;
    inserted += rowOutcomes.reduce((sum, r) => sum + (r.meta?.changes ?? 0), 0);
  }
  return inserted;
}

/**
 * Ingests unprocessed log objects from the bucket into D1; an object is marked processed only after all its rows are stored.
 *
 * @param {{ DB: D1Database, LOGS: R2Bucket }} env Worker environment.
 * @param {number} [maxObjects=100] Maximum objects to process in this run.
 * @returns {Promise<IngestResult>} Totals for this run.
 */
export async function ingestNewObjects(env, maxObjects = 100) {
  const reader = createBucketReader(env);
  const keys = await pendingKeys(env.DB, reader, maxObjects);
  const result = { objects: 0, rows: 0, skipped: 0, failed: 0 };
  for (const key of keys) {
    try {
      const body = await reader.get(key);
      if (!body) continue;
      const parsed = await readRecords(body);
      const rows = parsed.records.map(toRow).filter(Boolean);
      const empty = parsed.records.length === 0 && parsed.corrupt === 0 ? 1 : 0;
      result.rows += await storeObject(env.DB, key, rows);
      result.skipped += parsed.corrupt + empty + (parsed.records.length - rows.length);
      result.objects++;
    } catch (error) {
      console.error(`ingest failed for ${key}: ${error?.message ?? error}`);
      result.failed++;
    }
  }
  return result;
}
