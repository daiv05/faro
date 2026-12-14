const DAY_MS = 86400000;
const DEFAULT_RANGE_DAYS = 7;
const MAX_RANGE_DAYS = 90;

const EQUALS_FILTERS = {
  host: "host",
  country: "country",
  source: "source",
  cache: "cache_status",
  action: "security_action",
};

const FIELD_COLUMNS = {
  host: "host",
  path: "path",
  method: "method",
  status: "status",
  country: "country",
  city: "city",
  asn: "asn",
  ip: "ip",
  device: "device",
  referer: "referer",
  ua: "ua",
  source: "source",
  cache: "cache_status",
  action: "security_action",
  bot: "bot_verified_category",
  colo: "edge_colo",
};

const NUMERIC_FIELDS = new Set(["status", "asn"]);
const OPERATORS = new Set(["eq", "neq", "has", "nhas"]);
const MAX_CONDITIONS = 20;
const MAX_VALUE_LENGTH = 200;

/**
 * @typedef {Object} Condition
 * @property {string} field Key of FIELD_COLUMNS.
 * @property {"eq"|"neq"|"has"|"nhas"} op Equals, not equals, contains or does not contain.
 * @property {string} value Non-empty value.
 */

/**
 * Parses a `field:op:value` condition; the value may contain colons.
 *
 * @param {string} raw Raw `f` parameter value.
 * @returns {Condition|null} Condition, or null when it is malformed or not allowed.
 */
function parseCondition(raw) {
  const first = raw.indexOf(":");
  const second = raw.indexOf(":", first + 1);
  if (first < 1 || second < 0) return null;
  const field = raw.slice(0, first);
  const op = raw.slice(first + 1, second);
  const value = raw.slice(second + 1);
  if (!(field in FIELD_COLUMNS) || !OPERATORS.has(op) || !value || value.length > MAX_VALUE_LENGTH) return null;
  if (NUMERIC_FIELDS.has(field)) {
    if (op === "has" || op === "nhas") return null;
    const valid = field === "asn" ? /^\d+$/.test(value) : /^([1-5]xx|\d{3})$/.test(value);
    if (!valid) return null;
  }
  return { field, op, value };
}

/**
 * Builds the SQL fragment and bound values of one equality test.
 *
 * @param {Condition} c Condition with op `eq` or `neq`.
 * @returns {{ sql: string, binds: unknown[] }} Fragment.
 */
function equality(c) {
  const column = FIELD_COLUMNS[c.field];
  const negate = c.op === "neq";
  if (c.field === "status" && /^[1-5]xx$/.test(c.value)) {
    const low = Number(c.value[0]) * 100;
    const range = "status >= ? AND status < ?";
    return { sql: negate ? `(status IS NULL OR NOT (${range}))` : `(${range})`, binds: [low, low + 100] };
  }
  const value = NUMERIC_FIELDS.has(c.field) ? Number(c.value) : c.value;
  return { sql: negate ? `(${column} IS NULL OR ${column} <> ?)` : `${column} = ?`, binds: [value] };
}

/**
 * Builds the SQL fragment and bound values of one condition.
 *
 * @param {Condition} c Condition.
 * @returns {{ sql: string, binds: unknown[] }} Fragment.
 */
function conditionSql(c) {
  if (c.op === "eq" || c.op === "neq") return equality(c);
  const column = FIELD_COLUMNS[c.field];
  const pattern = `%${c.value.replace(/[\\%_]/g, "\\$&")}%`;
  return c.op === "has"
    ? { sql: `${column} LIKE ? ESCAPE '\\'`, binds: [pattern] }
    : { sql: `(${column} IS NULL OR ${column} NOT LIKE ? ESCAPE '\\')`, binds: [pattern] };
}

/**
 * Turns the repeated `f` parameters into SQL clauses: inclusions of one field are OR-ed together, everything else is AND-ed.
 *
 * @param {URLSearchParams} params Query parameters.
 * @returns {{ clauses: string[], binds: unknown[] }} Clauses and their bound values.
 */
function conditionClauses(params) {
  const conditions = params.getAll("f").map(parseCondition).filter(Boolean).slice(0, MAX_CONDITIONS);
  const groups = new Map();
  const exclusions = [];
  for (const c of conditions) {
    const part = conditionSql(c);
    if (c.op === "neq" || c.op === "nhas") exclusions.push(part);
    else groups.set(c.field, [...(groups.get(c.field) ?? []), part]);
  }
  const clauses = [];
  const binds = [];
  for (const parts of groups.values()) {
    clauses.push(`(${parts.map((p) => p.sql).join(" OR ")})`);
    for (const p of parts) binds.push(...p.binds);
  }
  for (const p of exclusions) {
    clauses.push(p.sql);
    binds.push(...p.binds);
  }
  return { clauses, binds };
}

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
 * @param {URLSearchParams} params Query parameters: from, to, host, country, status, source, cache, action, hops (`all` includes O2O hop rows) and repeated `f=field:op:value` conditions with op eq, neq, has or nhas.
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

  const extra = conditionClauses(params);
  clauses.push(...extra.clauses);
  binds.push(...extra.binds);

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
