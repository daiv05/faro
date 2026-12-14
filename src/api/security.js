import { buildFilter } from "../lib/filters.js";

const WAF_BUCKET_COUNT = 5;
const WAF_BUCKET_SIZE = 20;

/**
 * Computes security aggregates for the filtered range.
 *
 * @param {{ DB: D1Database }} env Worker environment.
 * @param {URLSearchParams} params Dashboard filters.
 * @param {number} [now=Date.now()] Reference time for default ranges.
 * @returns {Promise<{ blocks: object[], wafBuckets: { from: number, to: number, count: number }[], verifiedBots: object[], topIps: object[], topAsns: object[] }>} Security breakdowns.
 */
export async function security(env, params, now = Date.now()) {
  const filter = buildFilter(params, now);
  const [blocks, waf, bots, ips, asns] = await env.DB.batch([
    env.DB.prepare(
      `SELECT ts, host, path, ip, country, json_extract(raw, '$.SecurityRuleDescription') AS rule
       FROM requests WHERE ${filter.where} AND security_action = 'block' ORDER BY ts DESC LIMIT 100`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT MIN(waf_score / ${WAF_BUCKET_SIZE}, ${WAF_BUCKET_COUNT - 1}) AS bucket, COUNT(*) AS count
       FROM requests WHERE ${filter.where} AND waf_score IS NOT NULL GROUP BY bucket`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT bot_verified_category AS category, COUNT(*) AS requests FROM requests
       WHERE ${filter.where} AND bot_verified_category IS NOT NULL GROUP BY category ORDER BY requests DESC`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT ip, COUNT(*) AS requests, MAX(country) AS country FROM requests
       WHERE ${filter.where} AND ip IS NOT NULL GROUP BY ip ORDER BY requests DESC, ip LIMIT 25`,
    ).bind(...filter.binds),
    env.DB.prepare(
      `SELECT asn, COUNT(*) AS requests FROM requests
       WHERE ${filter.where} AND asn IS NOT NULL GROUP BY asn ORDER BY requests DESC, asn LIMIT 25`,
    ).bind(...filter.binds),
  ]);
  const counts = new Map(waf.results.map((r) => [r.bucket, r.count]));
  const wafBuckets = Array.from({ length: WAF_BUCKET_COUNT }, (_, i) => ({
    from: i * WAF_BUCKET_SIZE,
    to: i === WAF_BUCKET_COUNT - 1 ? 100 : (i + 1) * WAF_BUCKET_SIZE - 1,
    count: counts.get(i) ?? 0,
  }));
  return { blocks: blocks.results, wafBuckets, verifiedBots: bots.results, topIps: ips.results, topAsns: asns.results };
}
