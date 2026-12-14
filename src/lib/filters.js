const DAY_MS = 86400000;
const DEFAULT_RANGE_DAYS = 7;
export const MAX_RANGE_DAYS = 90;

const EQUALS_FILTERS = {
  host: "host",
  country: "country",
  source: "source",
  cache: "cache_status",
  action: "security_action",
};

/**
 * Parses a timestamp given as epoch milliseconds or an ISO date.
 *
 * @param {string|null} value Query parameter value.
 * @returns {number|null} Epoch milliseconds, or null when absent or invalid.
 */
function parseTime(value) {
  if (!value) return null;
  const n = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Builds a parameterized WHERE clause from dashboard query parameters.
 *
 * @param {URLSearchParams} params Query parameters: from, to, host, country, status, source, cache, action, hops (`all` includes O2O hop rows).
 * @param {number} [now=Date.now()] Reference time for defaults.
 * @returns {{ where: string, binds: unknown[] }} Clause using only `?` placeholders and its bound values.
 */
export function buildFilter(params, now = Date.now()) {
  const to = parseTime(params.get("to")) ?? now;
  let from = parseTime(params.get("from")) ?? to - DEFAULT_RANGE_DAYS * DAY_MS;
  if (to - from > MAX_RANGE_DAYS * DAY_MS) from = to - MAX_RANGE_DAYS * DAY_MS;
  const clauses = ["ts >= ?", "ts <= ?"];
  const binds = [from, to];
  if (params.get("hops") !== "all") clauses.push("o2o = 0");

  for (const [param, column] of Object.entries(EQUALS_FILTERS)) {
    const value = params.get(param);
    if (value) {
      clauses.push(`${column} = ?`);
      binds.push(value);
    }
  }

  const status = params.get("status");
  const statusClass = status && /^([1-5])xx$/.exec(status);
  if (statusClass) {
    clauses.push("status >= ? AND status < ?");
    binds.push(Number(statusClass[1]) * 100, Number(statusClass[1]) * 100 + 100);
  } else if (status && /^\d{3}$/.test(status)) {
    clauses.push("status = ?");
    binds.push(Number(status));
  }

  return { where: clauses.join(" AND "), binds };
}

/**
 * Returns the time bucket size suited to the filtered range.
 *
 * @param {{ binds: unknown[] }} filter Filter produced by buildFilter.
 * @returns {number} Bucket size in milliseconds.
 */
export function bucketSize(filter) {
  const span = filter.binds[1] - filter.binds[0];
  if (span <= 3 * 3600000) return 60000;
  if (span <= DAY_MS) return 600000;
  if (span <= 7 * DAY_MS) return 3600000;
  return 6 * 3600000;
}
