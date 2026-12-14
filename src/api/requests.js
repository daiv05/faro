import { buildFilter } from "../lib/filters.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const LIST_COLUMNS =
  "ray_id, zone, o2o, ts, host, path, method, status, country, city, asn, ip, device, ua, referer, source, cache_status, security_action, waf_score, bot_verified_category, ttfb_ms, origin_ms, origin_status, edge_colo, bytes_out";

/**
 * Parses and clamps the page size.
 *
 * @param {string|null} value Query parameter value.
 * @returns {number} Page size between 1 and 200.
 */
function pageSize(value) {
  const n = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(n)) return DEFAULT_LIMIT;
  return Math.min(Math.max(n, 1), MAX_LIMIT);
}

/**
 * Lists requests newest first, paginated by a `ts:ray_id:zone` cursor.
 *
 * @param {{ DB: D1Database }} env Worker environment.
 * @param {URLSearchParams} params Shared filters plus `q` (path substring or exact IP), `cursor` and `limit`.
 * @param {number} [now=Date.now()] Reference time for default ranges.
 * @returns {Promise<{ rows: object[], nextCursor?: string }>} Page of rows without the raw payload.
 */
export async function requests(env, params, now = Date.now()) {
  const filter = buildFilter(params, now);
  const clauses = [filter.where];
  const binds = [...filter.binds];
  const limit = pageSize(params.get("limit"));

  const q = params.get("q");
  if (q) {
    clauses.push("(path LIKE ? ESCAPE '\\' OR ip = ? OR ray_id = ?)");
    binds.push(`%${q.replace(/[\\%_]/g, "\\$&")}%`, q, q);
  }

  const cursor = /^(\d+):([\w-]+):(.*)$/.exec(params.get("cursor") ?? "");
  if (cursor) {
    clauses.push("(ts < ? OR (ts = ? AND (ray_id < ? OR (ray_id = ? AND zone < ?))))");
    binds.push(Number(cursor[1]), Number(cursor[1]), cursor[2], cursor[2], cursor[3]);
  }

  const { results } = await env.DB.prepare(
    `SELECT ${LIST_COLUMNS} FROM requests WHERE ${clauses.join(" AND ")} ORDER BY ts DESC, ray_id DESC, zone DESC LIMIT ${limit + 1}`,
  )
    .bind(...binds)
    .all();

  const rows = results.slice(0, limit);
  const last = rows.at(-1);
  return results.length > limit ? { rows, nextCursor: `${last.ts}:${last.ray_id}:${last.zone}` } : { rows };
}

/**
 * Returns the full original log record of a request.
 *
 * @param {{ DB: D1Database }} env Worker environment.
 * @param {string} rayId Ray identifier.
 * @param {string} [zone] Zone leg to select; defaults to the first leg of the request.
 * @returns {Promise<object|null>} Parsed record, or null when unknown.
 */
export async function requestDetail(env, rayId, zone) {
  const row = await env.DB.prepare("SELECT raw FROM requests WHERE ray_id = ? AND (? IS NULL OR zone = ?) ORDER BY o2o, zone LIMIT 1")
    .bind(rayId, zone ?? null, zone ?? null)
    .first();
  return row ? JSON.parse(row.raw) : null;
}
