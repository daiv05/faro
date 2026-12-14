export const TIME_ZONE = "America/El_Salvador";

const numberFormat = new Intl.NumberFormat("es-SV", { useGrouping: "always" });
const percentFormat = new Intl.NumberFormat("es-SV", { maximumFractionDigits: 1 });

/**
 * Formats an integer with thousands separators.
 *
 * @param {number|null|undefined} value Number to format.
 * @returns {string} Formatted number or an en dash when absent.
 */
export function formatNumber(value) {
  return value === null || value === undefined ? "–" : numberFormat.format(value);
}

/**
 * Formats a fraction as a percentage.
 *
 * @param {number|null|undefined} fraction Value between 0 and 1.
 * @returns {string} Percentage text or an en dash when absent.
 */
export function formatPercent(fraction) {
  return fraction === null || fraction === undefined ? "–" : `${percentFormat.format(fraction * 100)} %`;
}

/**
 * Formats a duration in milliseconds.
 *
 * @param {number|null|undefined} ms Duration.
 * @returns {string} Duration text or an en dash when absent.
 */
export function formatMs(ms) {
  return ms === null || ms === undefined ? "–" : `${numberFormat.format(Math.round(ms))} ms`;
}

/**
 * Formats a timestamp in the dashboard time zone.
 *
 * @param {number} ts Epoch milliseconds.
 * @param {Intl.DateTimeFormatOptions} options Formatting options.
 * @returns {string} Formatted date.
 */
export function formatTime(ts, options) {
  return new Intl.DateTimeFormat("es-SV", { timeZone: TIME_ZONE, ...options }).format(ts);
}

/**
 * Formats a timeline bucket label suited to the bucket size.
 *
 * @param {number} ts Bucket start in epoch milliseconds.
 * @param {number} bucketMs Bucket size in milliseconds.
 * @returns {string} Axis label.
 */
export function formatBucket(ts, bucketMs) {
  if (bucketMs <= 600000) return formatTime(ts, { hour: "2-digit", minute: "2-digit", hour12: false });
  if (bucketMs <= 3600000) return formatTime(ts, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  return formatTime(ts, { day: "numeric", month: "short", hour: "2-digit", hour12: false });
}

/**
 * Escapes text for safe insertion into HTML.
 *
 * @param {unknown} value Text to escape.
 * @returns {string} Escaped text.
 */
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
