export const RANGES = {
  "24h": { label: "24 h", ms: 86400000 },
  "7d": { label: "7 d", ms: 7 * 86400000 },
  "30d": { label: "30 d", ms: 30 * 86400000 },
  "90d": { label: "90 d", ms: 90 * 86400000 },
};

export const DEFAULT_RANGE = "7d";

export const MAX_WINDOW_MS = 90 * 86400000;

export const FILTER_KEYS = ["host", "country", "status", "source", "cache", "action", "hops", "q"];

/**
 * Parses the current location hash into a view name and its query parameters.
 *
 * @param {string} [hash=location.hash] Hash such as `#/traffic?range=7d&host=cv.deras.dev`.
 * @returns {{ view: string, query: URLSearchParams }} View name and parameters.
 */
export function parseHash(hash = location.hash) {
  const [path, search = ""] = hash.replace(/^#\/?/, "").split("?");
  return { view: path || "overview", query: new URLSearchParams(search) };
}

/**
 * Builds a hash link to a view, optionally patching the query parameters.
 *
 * @param {string} view View name.
 * @param {URLSearchParams} query Current parameters.
 * @param {Record<string, string|null>} [patch={}] Values to set; null removes a key.
 * @returns {string} Hash link.
 */
export function viewHref(view, query, patch = {}) {
  const next = new URLSearchParams(query);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === "") next.delete(key);
    else next.set(key, value);
  }
  const search = next.toString();
  return `#/${view}${search ? `?${search}` : ""}`;
}

/**
 * Resolves the time window of a query.
 *
 * @param {URLSearchParams} query Dashboard parameters.
 * @param {number} [now=Date.now()] Reference time.
 * @returns {{ from: number, to: number }} Window in epoch milliseconds.
 */
export function timeWindow(query, now = Date.now()) {
  const from = Number(query.get("from"));
  const to = Number(query.get("to"));
  const representable = Number.isFinite(new Date(from).getTime()) && Number.isFinite(new Date(to).getTime());
  if (query.get("range") === "custom" && representable && to > from) {
    return { from: Math.max(from, to - MAX_WINDOW_MS), to };
  }
  const span = (RANGES[query.get("range")] ?? RANGES[DEFAULT_RANGE]).ms;
  return { from: now - span, to: now };
}

/**
 * Converts dashboard parameters into API parameters.
 *
 * @param {URLSearchParams} query Dashboard parameters.
 * @param {string[]} [omit=[]] Filter keys to leave out.
 * @param {number} [now=Date.now()] Reference time.
 * @returns {URLSearchParams} API parameters.
 */
export function toApiParams(query, omit = [], now = Date.now()) {
  const { from, to } = timeWindow(query, now);
  const params = new URLSearchParams({ from: String(from), to: String(to) });
  for (const key of FILTER_KEYS) {
    if (!omit.includes(key) && query.get(key)) params.set(key, query.get(key));
  }
  return params;
}

/**
 * Navigates to the current or given view with patched query parameters.
 *
 * @param {Record<string, string|null>} patch Values to set; null removes a key.
 * @param {string} [view] Target view; defaults to the current one.
 * @returns {void}
 */
export function setFilters(patch, view) {
  const current = parseHash();
  location.hash = viewHref(view ?? current.view, current.query, patch);
}
