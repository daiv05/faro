import { getJson } from "./lib/api.js";
import { formatTime } from "./lib/format.js";
import { DEFAULT_RANGE, RANGES, parseHash, setFilters, timeWindow, toApiParams } from "./lib/query.js";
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

let activeView = null;
let container = null;
let lastOk = 0;
let renderToken = 0;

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
    <label class="check"><input type="checkbox" id="hops"> Incluir saltos entre zonas</label>`;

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

  chipsEl.replaceChildren(
    ...Object.entries(CHIP_LABELS)
      .filter(([key]) => query.get(key) && key !== "host")
      .map(([key, label]) => {
        const chip = document.createElement("span");
        chip.className = "chip";
        const text = document.createElement("span");
        text.textContent = `${label}: ${query.get(key)}`;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.setAttribute("aria-label", `Quitar filtro ${label}`);
        remove.textContent = "×";
        remove.addEventListener("click", () => setFilters({ [key]: null }));
        chip.append(text, remove);
        return chip;
      }),
  );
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
      target.innerHTML = `<p class="failure">No se pudieron cargar los datos. ${error.message}. Se reintentará en un minuto.</p>`;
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
window.addEventListener("hashchange", () => renderCurrent(true));
setInterval(() => {
  if (!document.hidden) renderCurrent(false);
}, REFRESH_MS);
setInterval(tickIndicator, 5000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - lastOk > REFRESH_MS) renderCurrent();
});
renderCurrent(true).then(tickIndicator);
