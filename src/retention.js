import { MAX_RANGE_DAYS } from "./lib/filters.js";

const DAY_MS = 86400000;

/**
 * Deletes requests older than the longest range the dashboard can query.
 *
 * @param {D1Database} db Database holding the requests table.
 * @param {number} [now=Date.now()] Reference time in epoch milliseconds.
 * @returns {Promise<number>} Rows deleted.
 */
export async function pruneOldRequests(db, now = Date.now()) {
  const result = await db.prepare("DELETE FROM requests WHERE ts < ?").bind(now - MAX_RANGE_DAYS * DAY_MS).run();
  return result.meta?.changes ?? 0;
}
