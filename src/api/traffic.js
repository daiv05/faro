import { buildFilter } from "../lib/filters.js";

/**
 * Builds a top-N grouping query over a column.
 *
 * @param {D1Database} db Database.
 * @param {string} column Column to group by.
 * @param {string} alias Output name for the grouped column.
 * @param {{ where: string, binds: unknown[] }} filter Filter clause.
 * @param {number} limit Maximum rows.
 * @returns {D1PreparedStatement} Prepared statement.
 */
function top(db, column, alias, filter, limit) {
  return db
    .prepare(
      `SELECT ${column} AS ${alias}, COUNT(*) AS requests FROM requests
       WHERE ${filter.where} AND ${column} IS NOT NULL GROUP BY ${column} ORDER BY requests DESC, ${column} LIMIT ${limit}`,
    )
    .bind(...filter.binds);
}

/**
 * Computes traffic aggregates for the filtered range.
 *
 * @param {{ DB: D1Database }} env Worker environment.
 * @param {URLSearchParams} params Dashboard filters.
 * @param {number} [now=Date.now()] Reference time for default ranges.
 * @returns {Promise<{ topPaths: object[], topReferers: object[], devices: object[], countries: object[], points: { lat: number, lon: number, count: number }[] }>} Traffic breakdowns.
 */
export async function traffic(env, params, now = Date.now()) {
  const filter = buildFilter(params, now);
  const [paths, referers, devices, countries, points] = await env.DB.batch([
    top(env.DB, "path", "path", filter, 25),
    top(env.DB, "referer", "referer", filter, 25),
    top(env.DB, "device", "device", filter, 10),
    top(env.DB, "country", "country", filter, 50),
    env.DB.prepare(
      `SELECT ROUND(lat, 2) AS lat, ROUND(lon, 2) AS lon, COUNT(*) AS count FROM requests
       WHERE ${filter.where} AND lat IS NOT NULL AND lon IS NOT NULL
       GROUP BY ROUND(lat, 2), ROUND(lon, 2) ORDER BY count DESC LIMIT 500`,
    ).bind(...filter.binds),
  ]);
  return {
    topPaths: paths.results,
    topReferers: referers.results,
    devices: devices.results,
    countries: countries.results,
    points: points.results,
  };
}
