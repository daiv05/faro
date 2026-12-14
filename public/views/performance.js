import { getJson } from "../lib/api.js";
import { escapeHtml, formatMs, formatNumber } from "../lib/format.js";
import { renderBars } from "../lib/lists.js";
import { excludeValue, toApiParams, viewHref } from "../lib/query.js";
import { beginRender, registerView } from "../lib/registry.js";
import { renderTable } from "../lib/table.js";

const CACHE_NAMES = {
  hit: "Servida desde caché",
  miss: "No estaba en caché",
  dynamic: "Contenido dinámico",
  expired: "Caché vencida",
  revalidated: "Caché revalidada",
  bypass: "Sin caché",
  unknown: "Sin dato",
  stale: "Caché antigua",
  updating: "Actualizando caché",
};

/**
 * Builds the static skeleton of the performance view.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function buildSkeleton(root) {
  root.innerHTML = `
    <dl class="kpis">
      <div class="kpi" id="p50"><dt>Tiempo hasta el primer byte, típico</dt><dd>–</dd><small>La mitad de las peticiones fue más rápida</small></div>
      <div class="kpi" id="p95"><dt>Tiempo hasta el primer byte, lento</dt><dd>–</dd><small>El 5 % más lento supera este valor</small></div>
      <div class="kpi" id="origin"><dt>Respuesta de tu servidor</dt><dd>–</dd><small>Promedio cuando Cloudflare lo consultó</small></div>
    </dl>
    <div class="grid-2">
      <section class="block"><h2 class="section-title">Caché</h2><ol class="bars" id="cache"></ol></section>
      <section class="block"><h2 class="section-title">Cómo leer esto</h2>
        <p class="note">Una petición servida desde caché no llega a tu servidor. Si casi todo es dinámico, cada visita depende de que tu servidor responda a tiempo.</p>
      </section>
    </div>
    <section class="block">
      <h2 class="section-title">Errores por ruta</h2>
      <div id="errors"></div>
    </section>`;
  root.dataset.ready = "1";
}

/**
 * Renders or refreshes the performance view.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {Promise<void>}
 */
async function render(root, query) {
  const stale = beginRender(root);
  const data = await getJson("/api/performance", toApiParams(query));
  if (stale()) return;
  if (!root.dataset.ready) buildSkeleton(root);

  root.querySelector("#p50 dd").textContent = formatMs(data.ttfbP50);
  root.querySelector("#p95 dd").textContent = formatMs(data.ttfbP95);
  root.querySelector("#origin dd").textContent = formatMs(data.originMsAvg);

  renderBars(root.querySelector("#cache"), data.cacheStatus, {
    name: (c) => CACHE_NAMES[c.status] ?? c.status,
    value: (c) => c.requests,
    onExclude: (c) => excludeValue("cache", c.status),
  });

  renderTable(
    root.querySelector("#errors"),
    [
      { label: "Estado", html: (e) => `<span class="pill ${e.status >= 500 ? "bad" : "warn"}">${e.status}</span>` },
      { label: "Dominio", html: (e) => escapeHtml(e.host) },
      {
        label: "Ruta",
        html: (e) => `<a href="${viewHref("explorer", query, { q: e.path, status: String(e.status) })}">${escapeHtml(e.path)}</a>`,
      },
      { label: "Veces", html: (e) => formatNumber(e.count), align: "right" },
    ],
    data.errors,
    "No hay errores en este rango.",
  );
}

registerView("performance", render);
