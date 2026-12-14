import { buildFilter } from "../lib/filters.js";

/**
 * Reads a nearest-rank percentile of the edge time to first byte.
 *
 * @param {D1Database} db Database.
 * @param {{ where: string, binds: unknown[] }} filter Filter clause.
 * @param {number} total Number of rows with a measured TTFB.
 * @param {number} fraction Percentile as a fraction between 0 and 1.
 * @returns {Promise<number|null>} Percentile value or null when there is no data.
 */
async function ttfbPercentile(db, filter, total, fraction) {
  if (total === 0) return null;
  const offset = Math.ceil(fraction * total) - 1;
  const row = await db
    .prepare(`SELECT ttfb_ms FROM requests WHERE ${filter.where} AND ttfb_ms IS NOT NULL ORDER BY ttfb_ms LIMIT 1 OFFSET ${offset}`)
    .bind(...filter.binds)
    .first();
  return row?.ttfb_ms ?? null;
}

/**
 * Computes performance and error aggregates for the filtered range.
 *
 * @param {{ DB: D1Database }} env Worker environment.
 * @param {URLSearchParams} params Dashboard filters.
 * @param {number} [now=Date.now()] Reference time for default ranges.
 * @returns {Promise<{ cacheStatus: object[], ttfbP50: number|null, ttfbP95: number|null, originMsAvg: number|null, errors: { status: number, host: string, path: string, count: number }[] }>} Performance breakdowns.
 */
export async function performance(env, params, now = Date.now()) {
  const filter = buildFilter(params, now);
  const [cache, stats, errors] = await env.DB.batch([
    env.DB.prepare(
      `SELECT cache_status AS status, COUNT(*) AS requests FROM requests
       WHERE ${filter.where} AND cache_status IS NOT NULL GROUP BY cache_status ORDER BY requests DESC`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT COUNT(ttfb_ms) AS ttfbCount, AVG(origin_ms) AS originMsAvg FROM requests WHERE ${filter.where}`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT status, host, path, COUNT(*) AS count FROM requests
       WHERE ${filter.where} AND status >= 400 GROUP BY status, host, path ORDER BY count DESC, status, host, path LIMIT 50`,
    ).bind(...filter.binds),
  ]);
  const { ttfbCount, originMsAvg } = stats.results[0];
  return {
    cacheStatus: cache.results,
    ttfbP50: await ttfbPercentile(env.DB, filter, ttfbCount, 0.5),
    ttfbP95: await ttfbPercentile(env.DB, filter, ttfbCount, 0.95),
    originMsAvg,
    errors: errors.results,
  };
}
