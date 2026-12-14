import { bucketSize, buildFilter } from "../lib/filters.js";

const CACHEABLE = "('hit','miss','expired','revalidated','stale','updating')";

/**
 * @typedef {Object} OverviewResponse
 * @property {{ requests: number, errors5xx: number, errors4xx: number, blocked: number, cacheHitRatio: number|null, uniqueIps: number }} totals
 * @property {number} bucketMs Size of each timeline bucket in milliseconds.
 * @property {{ bucket: number, s2xx: number, s3xx: number, s4xx: number, s5xx: number }[]} timeline
 * @property {{ host: string, requests: number }[]} byHost
 */

/**
 * Computes the overview aggregates for the filtered range.
 *
 * @param {{ DB: D1Database }} env Worker environment.
 * @param {URLSearchParams} params Dashboard filters.
 * @param {number} [now=Date.now()] Reference time for default ranges.
 * @returns {Promise<OverviewResponse>} Totals, timeline and per-host counts.
 */
export async function overview(env, params, now = Date.now()) {
  const filter = buildFilter(params, now);
  const size = bucketSize(filter);
  const [totals, timeline, hosts] = await env.DB.batch([
    env.DB.prepare(
      `SELECT COUNT(*) AS requests,
        COALESCE(SUM(status >= 500 AND status < 600), 0) AS errors5xx,
        COALESCE(SUM(status >= 400 AND status < 500), 0) AS errors4xx,
        COALESCE(SUM(security_action = 'block'), 0) AS blocked,
        COALESCE(SUM(cache_status = 'hit'), 0) AS hits,
        COALESCE(SUM(cache_status IN ${CACHEABLE}), 0) AS cacheable,
        COUNT(DISTINCT ip) AS uniqueIps
       FROM requests WHERE ${filter.where}`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT (ts / ${size}) * ${size} AS bucket,
        COALESCE(SUM(status >= 200 AND status < 300), 0) AS s2xx,
        COALESCE(SUM(status >= 300 AND status < 400), 0) AS s3xx,
        COALESCE(SUM(status >= 400 AND status < 500), 0) AS s4xx,
        COALESCE(SUM(status >= 500 AND status < 600), 0) AS s5xx
       FROM requests WHERE ${filter.where} GROUP BY bucket ORDER BY bucket`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT host, COUNT(*) AS requests FROM requests WHERE ${filter.where} AND host IS NOT NULL
       GROUP BY host ORDER BY requests DESC LIMIT 50`,
    ).bind(...filter.binds),
  ]);
  const t = totals.results[0];
  return {
    totals: {
      requests: t.requests,
      errors5xx: t.errors5xx,
      errors4xx: t.errors4xx,
      blocked: t.blocked,
      cacheHitRatio: t.cacheable > 0 ? t.hits / t.cacheable : null,
      uniqueIps: t.uniqueIps,
    },
    bucketMs: size,
    timeline: timeline.results,
    byHost: hosts.results,
  };
}
