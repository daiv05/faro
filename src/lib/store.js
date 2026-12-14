const COLUMNS = [
  "ray_id", "zone", "o2o", "ts", "host", "path", "method", "status", "country", "city", "lat", "lon", "asn", "ip",
  "device", "ua", "referer", "source", "cache_status", "security_action", "waf_score", "bot_verified_category",
  "ttfb_ms", "origin_ms", "origin_status", "edge_colo", "bytes_out", "raw",
];

const INSERT_SQL = `INSERT OR IGNORE INTO requests (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map(() => "?").join(", ")})`;

/**
 * Prepares the idempotent insert statement for a request row.
 *
 * @param {D1Database} db Database holding the requests table.
 * @param {import("./transform.js").RequestRow} row Row to insert.
 * @returns {D1PreparedStatement} Bound statement.
 */
export function prepareInsert(db, row) {
  return db.prepare(INSERT_SQL).bind(...COLUMNS.map((column) => row[column]));
}
