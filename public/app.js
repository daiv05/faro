import { getJson } from "./lib/api.js";
import { escapeHtml, formatTime } from "./lib/format.js";
import {
  DEFAULT_RANGE,
  FIELDS,
  FILTER_KEYS,
  OPERATORS,
  RANGES,
  addCondition,
  carriedQuery,
  changeConditions,
  getConditions,
  parseHash,
  setFilters,
  timeWindow,
  toApiParams,
  viewHref,
} from "./lib/query.js";
import { disposeView, getView } from "./lib/registry.js";

const REFRESH_MS = 60000;
const STALE_MS = 150000;

const TITLES = {
  overview: "Resumen",
  traffic: "Tráfico",
  security: "Seguridad",
  performance: "Rendimiento",
  explorer: "Explorador",
};

const CHIP_LABELS = {
  host: "Dominio",
  country: "País",
  status: "Estado",
  source: "Origen",
  cache: "Caché",
  action: "Acción",
  q: "Búsqueda",
};

const root = document.getElementById("view");
const filtersEl = document.getElementById("filters");
const chipsEl = document.getElementById("chips");
const updatedEl = document.getElementById("updated");
const dotEl = document.querySelector(".pulse-dot");
const advancedEl = document.getElementById("advanced");
const STORAGE_KEY = "faro.query";
const FIELD_LABELS = Object.fromEntries(FIELDS.map((f) => [f.key, f.label]));
const OPERATOR_LABELS = Object.fromEntries(OPERATORS.map((o) => [o.key, o.label]));

let activeView = null;
let container = null;
let lastOk = 0;
let renderToken = 0;

/**
 * Remembers the active filters so a later visit without parameters starts from them.
 *
 * @param {URLSearchParams} query Parameters to remember.
 * @returns {void}
 */
function saveQuery(query) {
  try {
    localStorage.setItem(STORAGE_KEY, query.toString());
  } catch {
    return;
  }
}

/**
 * Applies the remembered filters when the page opens without any parameter.
 *
 * @returns {void}
 */
function restoreQuery() {
  const { view, query } = parseHash();
  if ([...query].length) return;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) history.replaceState(null, "", `${location.pathname}${location.search}#/${view}?${saved}`);
  } catch {
    return;
  }
}

/**
 * Converts epoch milliseconds to the value format of a datetime-local input.
 *
 * @param {number} ms Epoch milliseconds.
 * @returns {string} Local date-time string.
 */
function toLocalInput(ms) {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

/**
 * Builds the filter controls once.
 *
 * @returns {void}
 */
function buildFilters() {
  filtersEl.innerHTML = `
    <div class="segmented" role="group" aria-label="Rango de tiempo">
      ${Object.entries(RANGES).map(([key, r]) => `<button type="button" data-range="${key}">${r.label}</button>`).join("")}
      <button type="button" data-range="custom">Otro</button>
    </div>
    <span class="field" id="custom-range" hidden>
      <input type="datetime-local" id="from" aria-label="Desde">
      <input type="datetime-local" id="to" aria-label="Hasta">
    </span>
    <label class="field">Dominio
      <select id="host"><option value="">Todos</option></select>
    </label>
    <label class="check"><input type="checkbox" id="hops"> Incluir saltos entre zonas</label>
    <button type="button" class="toggle" id="adv-toggle" aria-expanded="false" aria-controls="advanced">Filtros avanzados <span class="count" id="adv-count" hidden></span></button>`;

  filtersEl.addEventListener("click", (event) => {
    const button = event.target.closest("[data-range]");
    if (!button) return;
    const range = button.dataset.range;
    if (range === "custom") {
      const { from, to } = timeWindow(parseHash().query);
      setFilters({ range, from: String(from), to: String(to) });
    } else {
      setFilters({ range, from: null, to: null });
    }
  });
  filtersEl.querySelector("#adv-toggle").addEventListener("click", (e) => {
    const open = advancedEl.hidden;
    advancedEl.hidden = !open;
    e.currentTarget.setAttribute("aria-expanded", String(open));
    if (open) advancedEl.querySelector("#adv-value").focus();
  });
  filtersEl.querySelector("#host").addEventListener("change", (e) => setFilters({ host: e.target.value || null }));
  filtersEl.querySelector("#hops").addEventListener("change", (e) => setFilters({ hops: e.target.checked ? "all" : null }));
  const applyCustom = () => {
    const from = new Date(filtersEl.querySelector("#from").value).getTime();
    const to = new Date(filtersEl.querySelector("#to").value).getTime();
    if (Number.isFinite(from) && Number.isFinite(to) && to > from) setFilters({ range: "custom", from: String(from), to: String(to) });
  };
  filtersEl.querySelector("#from").addEventListener("change", applyCustom);
  filtersEl.querySelector("#to").addEventListener("change", applyCustom);
}

/**
 * Synchronizes the filter controls and chips with the current query.
 *
 * @param {URLSearchParams} query Current dashboard parameters.
 * @returns {void}
 */
function syncFilters(query) {
  const range = RANGES[query.get("range")] ? query.get("range") : query.get("range") === "custom" ? "custom" : DEFAULT_RANGE;
  for (const button of filtersEl.querySelectorAll("[data-range]")) {
    button.setAttribute("aria-pressed", String(button.dataset.range === range));
  }
  const custom = filtersEl.querySelector("#custom-range");
  custom.hidden = range !== "custom";
  if (range === "custom") {
    const { from, to } = timeWindow(query);
    filtersEl.querySelector("#from").value = toLocalInput(from);
    filtersEl.querySelector("#to").value = toLocalInput(to);
  }
  filtersEl.querySelector("#hops").checked = query.get("hops") === "all";
  const host = filtersEl.querySelector("#host");
  if (query.get("host") && ![...host.options].some((o) => o.value === query.get("host"))) {
    host.append(new Option(query.get("host"), query.get("host")));
  }
  host.value = query.get("host") ?? "";

  renderChips(query);
}

/**
 * Builds a removable chip.
 *
 * @param {string} text Visible label.
 * @param {string} removeLabel Accessible name of the remove button.
 * @param {() => void} onRemove Called when the chip is removed.
 * @param {boolean} [exclude=false] Whether the chip represents an exclusion.
 * @returns {HTMLElement} Chip element.
 */
function chip(text, removeLabel, onRemove, exclude = false) {
  const el = document.createElement("span");
  el.className = exclude ? "chip exclude" : "chip";
  const label = document.createElement("span");
  label.textContent = text;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.setAttribute("aria-label", removeLabel);
  remove.textContent = "×";
  remove.addEventListener("click", onRemove);
  el.append(label, remove);
  return el;
}

/**
 * Renders the active filters as chips and updates the advanced-filters counter.
 *
 * @param {URLSearchParams} query Current dashboard parameters.
 * @returns {void}
 */
function renderChips(query) {
  const simple = Object.entries(CHIP_LABELS)
    .filter(([key]) => query.get(key) && key !== "host")
    .map(([key, label]) => chip(`${label}: ${query.get(key)}`, `Quitar filtro ${label}`, () => setFilters({ [key]: null })));
  const conditions = getConditions(query).map((c) =>
    chip(
      `${FIELD_LABELS[c.field] ?? c.field} ${OPERATOR_LABELS[c.op] ?? c.op} ${c.value}`,
      `Quitar filtro ${FIELD_LABELS[c.field] ?? c.field} ${OPERATOR_LABELS[c.op] ?? c.op} ${c.value}`,
      () => changeConditions((list) => list.filter((raw) => raw !== c.raw)),
      c.op === "neq" || c.op === "nhas",
    ),
  );
  const all = [...simple, ...conditions];
  if (query.get("host")) all.unshift(chip(`Dominio: ${query.get("host")}`, "Quitar filtro Dominio", () => setFilters({ host: null })));
  if (all.length > 1) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "clear";
    clear.textContent = "Quitar todos";
    clear.addEventListener("click", () => {
      const next = new URLSearchParams(query);
      for (const key of [...FILTER_KEYS, "f"]) next.delete(key);
      location.hash = viewHref(parseHash().view, next);
    });
    all.push(clear);
  }
  chipsEl.replaceChildren(...all);
  const count = conditions.length;
  const badge = filtersEl.querySelector("#adv-count");
  badge.hidden = count === 0;
  badge.textContent = String(count);
}

/**
 * Builds the advanced filter form once.
 *
 * @returns {void}
 */
function buildAdvanced() {
  advancedEl.innerHTML = `
    <label class="field">Campo
      <select id="adv-field">${FIELDS.map((f) => `<option value="${f.key}">${f.label}</option>`).join("")}</select>
    </label>
    <label class="field"><span class="sr-only">Operador</span>
      <select id="adv-op" aria-label="Operador">${OPERATORS.map((o) => `<option value="${o.key}">${o.label}</option>`).join("")}</select>
    </label>
    <label class="field"><span class="sr-only">Valor</span>
      <input type="text" id="adv-value" placeholder="Valor, por ejemplo /api o 5xx" maxlength="200" required autocomplete="off">
    </label>
    <button type="submit" class="primary">Añadir filtro</button>
    <p class="note">Varios filtros "es" del mismo campo suman resultados. Los demás se combinan y restringen.</p>`;
  advancedEl.addEventListener("submit", (event) => {
    event.preventDefault();
    const field = advancedEl.querySelector("#adv-field").value;
    const op = advancedEl.querySelector("#adv-op").value;
    const input = advancedEl.querySelector("#adv-value");
    const value = input.value.trim();
    if (!value) return;
    input.value = "";
    addCondition(`${field}:${op}:${value}`);
  });
}

/**
 * Loads the domain list for the host selector, ignoring the current host filter.
 *
 * @param {URLSearchParams} query Current dashboard parameters.
 * @returns {Promise<void>}
 */
async function loadHosts(query) {
  try {
    const data = await getJson("/api/overview", toApiParams(query, ["host"]));
    const select = filtersEl.querySelector("#host");
    const current = query.get("host") ?? "";
    select.replaceChildren(new Option("Todos", ""), ...data.byHost.map((h) => new Option(`${h.host} (${h.requests})`, h.host)));
    if (current && ![...select.options].some((o) => o.value === current)) select.append(new Option(current, current));
    select.value = current;
  } catch {
    return;
  }
}

/**
 * Renders the view named in the hash, refreshing in place when the view has not changed.
 *
 * @param {boolean} [withHosts=true] Whether to reload the domain list for the selector.
 * @returns {Promise<void>}
 */
async function renderCurrent(withHosts = true) {
  const token = ++renderToken;
  const { view, query } = parseHash();
  const name = TITLES[view] ? view : "overview";
  document.getElementById("view-title").textContent = TITLES[name];
  document.title = `${TITLES[name]} · Faro`;
  for (const link of document.querySelectorAll(".nav a")) {
    if (link.dataset.view === name) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  syncFilters(query);
  const carried = carriedQuery(query);
  for (const link of document.querySelectorAll("[data-view], .brand")) {
    link.setAttribute("href", viewHref(link.dataset.view ?? "overview", carried));
  }
  saveQuery(carried);

  if (activeView !== name) {
    if (container) disposeView(container);
    container = document.createElement("div");
    root.replaceChildren(container);
    activeView = name;
    if (!getView(name)) await import(`./views/${name}.js`).catch(() => null);
  }
  const target = container;
  const render = getView(name);
  if (!render) {
    target.innerHTML = '<p class="empty">Esta vista aún no está disponible.</p>';
    return;
  }
  try {
    await render(target, query);
    if (token === renderToken) lastOk = Date.now();
  } catch (error) {
    if (!target.dataset.ready) {
      target.innerHTML = `<p class="failure">No se pudieron cargar los datos. ${escapeHtml(error.message)}. Se reintentará en un minuto.</p>`;
    }
  }
  if (withHosts) loadHosts(query);
}

/**
 * Updates the "last updated" indicator in the rail.
 *
 * @returns {void}
 */
function tickIndicator() {
  if (!lastOk) return;
  const age = Date.now() - lastOk;
  const seconds = Math.round(age / 1000);
  updatedEl.textContent = seconds < 5 ? "Actualizado ahora" : `Actualizado hace ${seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`}`;
  dotEl.classList.toggle("stale", age > STALE_MS);
  updatedEl.title = formatTime(lastOk, { dateStyle: "medium", timeStyle: "medium" });
}

buildFilters();
buildAdvanced();
restoreQuery();
window.addEventListener("hashchange", () => renderCurrent(true));
setInterval(() => {
  if (!document.hidden) renderCurrent(false);
}, REFRESH_MS);
setInterval(tickIndicator, 5000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - lastOk > REFRESH_MS) renderCurrent();
});
renderCurrent(true).then(tickIndicator);
