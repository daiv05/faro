import { getJson } from "../lib/api.js";
import { escapeHtml, formatMs, formatNumber, formatTime } from "../lib/format.js";
import { setFilters, toApiParams } from "../lib/query.js";
import { beginRender, onDispose, registerView } from "../lib/registry.js";

const COLUMNS = [
  { key: "ts", label: "Hora", html: (r) => escapeHtml(formatTime(r.ts, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })) },
  { key: "status", label: "Estado", html: (r) => `<span class="pill ${r.status >= 500 ? "bad" : r.status >= 400 ? "warn" : ""}">${r.status ?? "–"}</span>` },
  { key: "method", label: "Método", html: (r) => escapeHtml(r.method ?? "") },
  { key: "host", label: "Dominio", html: (r) => escapeHtml(r.host ?? "") },
  { key: "path", label: "Ruta", html: (r) => escapeHtml(r.path ?? "") },
  { key: "country", label: "País", html: (r) => escapeHtml((r.country ?? "").toUpperCase()) },
  { key: "ip", label: "IP", html: (r) => escapeHtml(r.ip ?? "") },
  { key: "cache_status", label: "Caché", html: (r) => escapeHtml(r.cache_status ?? "") },
  { key: "ttfb_ms", label: "TTFB", html: (r) => formatMs(r.ttfb_ms) },
];

/**
 * Builds the static skeleton of the explorer.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function buildSkeleton(root) {
  root.innerHTML = `
    <div class="searchbar">
      <label class="field">Buscar
        <input type="search" id="q" placeholder="Ruta, IP o Ray ID" autocomplete="off">
      </label>
      <span class="note" id="count"></span>
    </div>
    <div class="table-wrap">
      <table class="table explorer">
        <thead><tr>${COLUMNS.map((c) => `<th scope="col" aria-sort="none"><button type="button" data-sort="${c.key}">${c.label}</button></th>`).join("")}</tr></thead>
        <tbody id="rows"></tbody>
      </table>
    </div>
    <p class="note" id="status" role="status"></p>
    <div id="sentinel" aria-hidden="true"></div>
    <aside class="detail" id="detail" hidden aria-label="Detalle de la petición"></aside>`;
  root.dataset.ready = "1";
}

/**
 * Compares two rows by a column with nulls last.
 *
 * @param {string} key Column key.
 * @param {number} dir 1 for ascending, -1 for descending.
 * @returns {(a: object, b: object) => number} Comparator.
 */
function comparator(key, dir) {
  return (a, b) => {
    const x = a[key];
    const y = b[key];
    if (x === y) return 0;
    if (x === null || x === undefined) return 1;
    if (y === null || y === undefined) return -1;
    return (x > y ? 1 : -1) * dir;
  };
}

/**
 * Draws all loaded rows in the current sort order.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function drawRows(root) {
  const state = root.__state;
  const rows = [...state.rows].sort(comparator(state.sort.key, state.sort.dir));
  root.querySelector("#rows").innerHTML = rows
    .map(
      (r) =>
        `<tr tabindex="0" data-ray="${escapeHtml(r.ray_id)}" data-zone="${escapeHtml(r.zone)}">${COLUMNS.map((c) => `<td>${c.html(r)}</td>`).join("")}</tr>`,
    )
    .join("");
  for (const th of root.querySelectorAll("th")) {
    const key = th.querySelector("button").dataset.sort;
    th.setAttribute("aria-sort", key === state.sort.key ? (state.sort.dir === 1 ? "ascending" : "descending") : "none");
  }
  root.querySelector("#count").textContent = `${formatNumber(state.rows.length)} cargadas`;
  root.querySelector("#status").textContent = state.rows.length ? (state.cursor ? "" : "Fin de los resultados.") : state.loading ? "" : "No hay peticiones con estos filtros.";
}

/**
 * Loads the next page of results.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {Promise<void>}
 */
async function loadMore(root, query) {
  const state = root.__state;
  if (state.loading || state.done) return;
  const key = state.key;
  state.loading = true;
  try {
    const params = toApiParams(query);
    params.set("limit", "100");
    if (state.cursor) params.set("cursor", state.cursor);
    const page = await getJson("/api/requests", params);
    if (state.key !== key) return;
    for (const row of page.rows) {
      const id = `${row.ray_id}|${row.zone}`;
      if (!state.seen.has(id)) {
        state.seen.add(id);
        state.rows.push(row);
      }
    }
    state.cursor = page.nextCursor;
    state.done = !page.nextCursor;
  } finally {
    if (state.key === key) state.loading = false;
  }
  drawRows(root);
}

/**
 * Prepends rows newer than the loaded ones without resetting the scroll position.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @param {() => boolean} stale Reports whether the render that started this refresh is obsolete.
 * @returns {Promise<void>}
 */
async function refreshHead(root, query, stale) {
  const state = root.__state;
  const key = state.key;
  const params = toApiParams(query);
  params.set("limit", "100");
  const page = await getJson("/api/requests", params);
  if (stale() || state.key !== key) return;
  let added = 0;
  for (const row of page.rows) {
    const id = `${row.ray_id}|${row.zone}`;
    if (!state.seen.has(id)) {
      state.seen.add(id);
      state.rows.push(row);
      added++;
    }
  }
  if (added) drawRows(root);
}

/**
 * Opens the detail panel for a request.
 *
 * @param {HTMLElement} root View root.
 * @param {string} rayId Ray identifier.
 * @param {string} zone Zone leg of the request.
 * @returns {Promise<void>}
 */
async function openDetail(root, rayId, zone) {
  const panel = root.querySelector("#detail");
  panel.hidden = false;
  panel.innerHTML = '<p class="note">Cargando…</p>';
  try {
    const params = new URLSearchParams(zone ? { zone } : {});
    const r = await getJson(`/api/requests/${encodeURIComponent(rayId)}`, params);
    const headers = (title, h) =>
      h && Object.keys(h).length
        ? `<h3>${title}</h3><dl class="kv">${Object.entries(h).map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(Array.isArray(v) ? v.join(", ") : v)}</dd>`).join("")}</dl>`
        : "";
    const facts = [
      ["Estado", r.EdgeResponseStatus],
      ["Dominio", r.ClientRequestHost],
      ["País y ciudad", [r.ClientCountry?.toUpperCase(), r.ClientCity].filter(Boolean).join(" · ")],
      ["IP", r.ClientIP],
      ["Red (ASN)", r.ClientASN],
      ["Dispositivo", r.ClientDeviceType],
      ["Navegador", r.ClientRequestUserAgent],
      ["Viene de", r.ClientRequestReferer],
      ["Caché", r.CacheCacheStatus],
      ["Primer byte", r.EdgeTimeToFirstByteMs === undefined ? "" : `${r.EdgeTimeToFirstByteMs} ms`],
      ["Respuesta del servidor", r.OriginResponseDurationMs ? `${r.OriginResponseDurationMs} ms` : ""],
      ["Puntuación de ataque", r.WAFAttackScore],
      ["Acción de seguridad", r.SecurityAction],
      ["Zona", r.ZoneName],
      ["Ray ID", r.RayID],
    ].filter(([, v]) => v !== undefined && v !== null && v !== "");
    panel.innerHTML = `
      <div class="detail-head">
        <div><h2 class="section-title">${escapeHtml(r.ClientRequestMethod)} ${escapeHtml(r.ClientRequestPath)}</h2>
        <p class="note">${escapeHtml(formatTime(Date.parse(r.EdgeStartTimestamp || r.EdgeEndTimestamp), { dateStyle: "medium", timeStyle: "medium", hour12: false }))}</p></div>
        <button type="button" class="close" aria-label="Cerrar detalle">×</button>
      </div>
      <dl class="kv">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v)}</dd>`).join("")}</dl>
      ${headers("Cabeceras de la petición", r.RequestHeaders)}
      ${headers("Cabeceras de la respuesta", r.ResponseHeaders)}
      <details><summary>Registro completo</summary><pre>${escapeHtml(JSON.stringify(r, null, 2))}</pre></details>`;
    panel.querySelector(".close").addEventListener("click", () => closeDetail(root));
    panel.querySelector(".close").focus();
  } catch (error) {
    panel.innerHTML = `<p class="failure">No se pudo cargar el detalle. ${escapeHtml(error.message)}</p>`;
  }
}

/**
 * Closes the detail panel.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function closeDetail(root) {
  root.querySelector("#detail").hidden = true;
}

/**
 * Attaches the interactive behavior of the explorer once.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function bind(root) {
  const state = root.__state;
  const body = root.querySelector("#rows");
  body.addEventListener("click", (e) => {
    const tr = e.target.closest("tr");
    if (tr) openDetail(root, tr.dataset.ray, tr.dataset.zone);
  });
  body.addEventListener("keydown", (e) => {
    const tr = e.target.closest("tr");
    if (tr && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      openDetail(root, tr.dataset.ray, tr.dataset.zone);
    }
  });
  root.querySelector("thead").addEventListener("click", (e) => {
    const key = e.target.closest("[data-sort]")?.dataset.sort;
    if (!key) return;
    state.sort = { key, dir: state.sort.key === key ? -state.sort.dir : 1 };
    drawRows(root);
  });
  let timer;
  root.querySelector("#q").addEventListener("input", (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => setFilters({ q: e.target.value.trim() || null }), 350);
  });
  const onKey = (e) => {
    if (e.key === "Escape") closeDetail(root);
  };
  document.addEventListener("keydown", onKey);
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((en) => en.isIntersecting)) loadMore(root, state.query);
  }, { rootMargin: "400px" });
  observer.observe(root.querySelector("#sentinel"));
  onDispose(root, () => {
    clearTimeout(timer);
    document.removeEventListener("keydown", onKey);
    observer.disconnect();
  });
}

/**
 * Renders or refreshes the explorer.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {Promise<void>}
 */
async function render(root, query) {
  const stale = beginRender(root);
  if (!root.dataset.ready) buildSkeleton(root);
  const search = root.querySelector("#q");
  if (document.activeElement !== search) search.value = query.get("q") ?? "";

  const key = query.toString();
  if (!root.__state) {
    root.__state = { key: "", rows: [], seen: new Set(), cursor: undefined, done: false, loading: false, sort: { key: "ts", dir: -1 }, query };
    bind(root);
  }
  const state = root.__state;
  state.query = query;
  if (state.key === key) {
    await refreshHead(root, query, stale);
    return;
  }
  Object.assign(state, { key, rows: [], seen: new Set(), cursor: undefined, done: false, loading: false });
  closeDetail(root);
  drawRows(root);
  await loadMore(root, query);
}

registerView("explorer", render);
