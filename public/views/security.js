import { getJson } from "../lib/api.js";
import { INK, axisStyle, createChart, tooltipStyle } from "../lib/charts.js";
import { escapeHtml, formatNumber, formatTime } from "../lib/format.js";
import { renderBars } from "../lib/lists.js";
import { excludeValue, setFilters, toApiParams } from "../lib/query.js";
import { beginRender, registerView } from "../lib/registry.js";
import { renderTable } from "../lib/table.js";

const WAF_LABELS = ["Muy sospechosas", "Sospechosas", "Dudosas", "Probablemente limpias", "Limpias"];

/**
 * Builds the static skeleton of the security view.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function buildSkeleton(root) {
  root.innerHTML = `
    <section class="block">
      <h2 class="section-title">Peticiones bloqueadas</h2>
      <div id="blocks"></div>
    </section>
    <section class="block">
      <h2 class="section-title">Qué tan sospechoso es el tráfico</h2>
      <div class="chart" id="waf" style="height:260px" role="img" aria-label="Distribución de la puntuación de ataque"></div>
      <p class="note">Cloudflare puntúa cada petición de 1 a 99. Una puntuación baja significa más probabilidad de ataque.</p>
    </section>
    <div class="grid-2">
      <section class="block"><h2 class="section-title">IPs más activas</h2><ol class="bars" id="ips"></ol></section>
      <section class="block"><h2 class="section-title">Redes más activas</h2><ol class="bars" id="asns"></ol></section>
      <section class="block"><h2 class="section-title">Bots verificados</h2><ol class="bars" id="bots"></ol></section>
    </div>`;
  root.dataset.ready = "1";
}

/**
 * Renders or refreshes the security view.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {Promise<void>}
 */
async function render(root, query) {
  const stale = beginRender(root);
  const data = await getJson("/api/security", toApiParams(query));
  if (stale()) return;
  if (!root.dataset.ready) buildSkeleton(root);
  root.__state ??= { chart: createChart(root, root.querySelector("#waf")) };

  renderTable(
    root.querySelector("#blocks"),
    [
      { label: "Cuándo", html: (r) => escapeHtml(formatTime(r.ts, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })) },
      { label: "Dominio", html: (r) => escapeHtml(r.host) },
      { label: "Ruta", html: (r) => escapeHtml(r.path) },
      { label: "IP", html: (r) => `<a href="#/explorer?q=${encodeURIComponent(r.ip)}">${escapeHtml(r.ip)}</a>` },
      { label: "País", html: (r) => escapeHtml((r.country ?? "").toUpperCase()) },
      { label: "Regla", html: (r) => escapeHtml(r.rule ?? "Sin descripción") },
    ],
    data.blocks,
    "No hubo bloqueos en este rango.",
  );

  root.__state.chart.setOption(
    {
      animationDuration: 600,
      grid: { left: 44, right: 8, top: 10, bottom: 28 },
      tooltip: { ...tooltipStyle(), trigger: "axis", valueFormatter: (v) => `${formatNumber(v)} peticiones` },
      xAxis: {
        type: "category",
        data: data.wafBuckets.map((b, i) => `${WAF_LABELS[i]}\n(${b.from}–${b.to})`),
        ...axisStyle(),
        splitLine: { show: false },
        axisLabel: { ...axisStyle().axisLabel, interval: 0 },
      },
      yAxis: { type: "value", minInterval: 1, ...axisStyle(), axisLine: { show: false } },
      series: [
        {
          type: "bar",
          data: data.wafBuckets.map((b) => b.count),
          barCategoryGap: "35%",
          itemStyle: { color: "#257de0", borderRadius: [3, 3, 0, 0] },
          emphasis: { itemStyle: { borderColor: INK, borderWidth: 1 } },
        },
      ],
    },
    false,
  );

  renderBars(root.querySelector("#ips"), data.topIps, {
    name: (i) => `${i.ip}${i.country ? ` · ${i.country.toUpperCase()}` : ""}`,
    value: (i) => i.requests,
    onClick: (i) => setFilters({ q: i.ip }, "explorer"),
    onExclude: (i) => excludeValue("ip", i.ip),
  });
  renderBars(root.querySelector("#asns"), data.topAsns, { name: (a) => `AS${a.asn}`, value: (a) => a.requests, onExclude: (a) => excludeValue("asn", a.asn) });
  renderBars(root.querySelector("#bots"), data.verifiedBots, { name: (b) => b.category, value: (b) => b.requests, onExclude: (b) => excludeValue("bot", b.category) });
}

registerView("security", render);
