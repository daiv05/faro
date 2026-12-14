/**
 * @typedef {Object} RequestRow
 * @property {string} ray_id
 * @property {string} zone Zone that logged the record; the empty string when unknown.
 * @property {number} o2o 1 when the record is the downstream leg of a request proxied between zones.
 * @property {number} ts Epoch milliseconds of the request start.
 * @property {string|null} host
 * @property {string|null} path
 * @property {string|null} method
 * @property {number|null} status
 * @property {string|null} country
 * @property {string|null} city
 * @property {number|null} lat
 * @property {number|null} lon
 * @property {number|null} asn
 * @property {string|null} ip
 * @property {string|null} device
 * @property {string|null} ua
 * @property {string|null} referer
 * @property {string|null} source
 * @property {string|null} cache_status
 * @property {string|null} security_action
 * @property {number|null} waf_score
 * @property {string|null} bot_verified_category
 * @property {number|null} ttfb_ms
 * @property {number|null} origin_ms
 * @property {number|null} origin_status
 * @property {string|null} edge_colo
 * @property {number|null} bytes_out
 * @property {string} raw Original record serialized as JSON.
 */

/**
 * Converts a value to a finite number or null.
 *
 * @param {unknown} value Raw value from a log record.
 * @returns {number|null} Finite number or null.
 */
function num(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Converts empty strings and missing values to null.
 *
 * @param {unknown} value Raw value from a log record.
 * @returns {string|null} Non-empty string or null.
 */
function str(value) {
  return value === undefined || value === null || value === "" ? null : String(value);
}

/**
 * Converts a duration to a number, treating zero as not measured.
 *
 * @param {unknown} value Raw duration in milliseconds.
 * @returns {number|null} Positive duration or null.
 */
function positive(value) {
  const n = num(value);
  return n !== null && n > 0 ? n : null;
}

/**
 * Converts a Logpush HTTP request record into a database row.
 *
 * @param {Record<string, any>} record Parsed Logpush record.
 * @returns {RequestRow|null} Row, or null when the record is not an HTTP request.
 */
export function toRow(record) {
  if (!record || !record.RayID) return null;
  const ts = Date.parse(record.EdgeStartTimestamp || record.EdgeEndTimestamp || "");
  if (Number.isNaN(ts)) return null;
  return {
    ray_id: record.RayID,
    zone: str(record.ZoneName) ?? "",
    o2o: record.EdgeCFConnectingO2O ? 1 : 0,
    ts,
    host: str(record.ClientRequestHost),
    path: str(record.ClientRequestPath),
    method: str(record.ClientRequestMethod),
    status: num(record.EdgeResponseStatus),
    country: str(record.ClientCountry),
    city: str(record.ClientCity),
    lat: num(record.ClientLatitude),
    lon: num(record.ClientLongitude),
    asn: num(record.ClientASN),
    ip: str(record.ClientIP),
    device: str(record.ClientDeviceType),
    ua: str(record.ClientRequestUserAgent),
    referer: str(record.ClientRequestReferer),
    source: str(record.ClientRequestSource),
    cache_status: str(record.CacheCacheStatus),
    security_action: str(record.SecurityAction),
    waf_score: num(record.WAFAttackScore),
    bot_verified_category: str(record.VerifiedBotCategory),
    ttfb_ms: num(record.EdgeTimeToFirstByteMs),
    origin_ms: positive(record.OriginResponseDurationMs),
    origin_status: positive(record.OriginResponseStatus),
    edge_colo: str(record.EdgeColoCode),
    bytes_out: num(record.EdgeResponseBytes),
    raw: JSON.stringify(record),
  };
}
