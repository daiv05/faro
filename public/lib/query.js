export const RANGES = {
  "24h": { label: "24 h", ms: 86400000 },
  "7d": { label: "7 d", ms: 7 * 86400000 },
  "30d": { label: "30 d", ms: 30 * 86400000 },
  "90d": { label: "90 d", ms: 90 * 86400000 },
};

export const DEFAULT_RANGE = "7d";

export const MAX_WINDOW_MS = 90 * 86400000;

export const FILTER_KEYS = ["host", "country", "status", "source", "cache", "action", "hops", "q"];

export const FIELDS = [
  { key: "host", label: "Dominio" },
  { key: "path", label: "Ruta" },
  { key: "status", label: "Estado (404 o 5xx)" },
  { key: "method", label: "Método" },
  { key: "country", label: "País" },
  { key: "city", label: "Ciudad" },
  { key: "ip", label: "IP" },
  { key: "asn", label: "Red (ASN)" },
  { key: "device", label: "Dispositivo" },
  { key: "ua", label: "Navegador" },
  { key: "referer", label: "Viene de" },
  { key: "source", label: "Origen de la petición" },
  { key: "cache", label: "Caché" },
  { key: "action", label: "Acción de seguridad" },
  { key: "bot", label: "Bot verificado" },
  { key: "colo", label: "Centro de datos" },
];

export const OPERATORS = [
  { key: "eq", label: "es" },
  { key: "neq", label: "no es" },
  { key: "has", label: "contiene" },
  { key: "nhas", label: "no contiene" },
];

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
  for (const condition of query.getAll("f")) params.append("f", condition);
  return params;
}

/**
 * Parses the repeated `f` parameters into conditions.
 *
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {{ raw: string, field: string, op: string, value: string }[]} Well-formed conditions.
 */
export function getConditions(query) {
  return query
    .getAll("f")
    .map((raw) => {
      const first = raw.indexOf(":");
      const second = raw.indexOf(":", first + 1);
      if (first < 1 || second < 0) return null;
      return { raw, field: raw.slice(0, first), op: raw.slice(first + 1, second), value: raw.slice(second + 1) };
    })
    .filter(Boolean);
}

/**
 * Returns the parameters that should follow the user across views.
 *
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {URLSearchParams} Copy without the explorer-only search term.
 */
export function carriedQuery(query) {
  const carried = new URLSearchParams(query);
  carried.delete("q");
  return carried;
}

/**
 * Replaces the conditions of the current view.
 *
 * @param {(current: string[]) => string[]} change Receives the current raw conditions and returns the new list.
 * @returns {void}
 */
export function changeConditions(change) {
  const { view, query } = parseHash();
  const next = change(query.getAll("f"));
  query.delete("f");
  for (const raw of next) query.append("f", raw);
  const search = query.toString();
  location.hash = `#/${view}${search ? `?${search}` : ""}`;
}

/**
 * Adds a condition to the current view unless it is already present.
 *
 * @param {string} raw Condition as `field:op:value`.
 * @returns {void}
 */
export function addCondition(raw) {
  changeConditions((list) => (list.includes(raw) ? list : [...list, raw]));
}

/**
 * Excludes a value of a field from every view.
 *
 * @param {string} field Field key from FIELDS.
 * @param {string|number} value Value to exclude.
 * @returns {void}
 */
export function excludeValue(field, value) {
  addCondition(`${field}:neq:${value}`);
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
