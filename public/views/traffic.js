import { getJson } from "../lib/api.js";
import { PAPER, RULE, createChart, tooltipStyle } from "../lib/charts.js";
import { formatNumber } from "../lib/format.js";
import { renderBars } from "../lib/lists.js";
import { excludeValue, setFilters, toApiParams } from "../lib/query.js";
import { beginRender, registerView } from "../lib/registry.js";

const DEVICE_NAMES = { desktop: "Ordenador", mobile: "Móvil", tablet: "Tableta" };

const REGION_NAMES = new Intl.DisplayNames(["es"], { type: "region" });

let mapReady;

/**
 * Registers the world map once.
 *
 * @returns {Promise<void>}
 */
function loadMap() {
  mapReady ??= fetch("/assets/world.json")
    .then((r) => r.json())
    .then((geo) => echarts.registerMap("world", geo));
  return mapReady;
}

/**
 * Names a country code in Spanish.
 *
 * @param {string} code ISO 3166-1 alpha-2 code.
 * @returns {string} Country name, or the uppercase code when unknown.
 */
function countryName(code) {
  try {
    return `${REGION_NAMES.of(code.toUpperCase())} (${code.toUpperCase()})`;
  } catch {
    return code.toUpperCase();
  }
}

/**
 * Builds the static skeleton of the traffic view.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function buildSkeleton(root) {
  root.innerHTML = `
    <section class="block">
      <h2 class="section-title">De dónde vienen</h2>
      <div class="map" id="map" role="img" aria-label="Mapa de origen de las peticiones"></div>
      <p class="note">El tamaño del punto indica cuántas peticiones llegaron desde esa ubicación.</p>
    </section>
    <div class="grid-2">
      <section class="block"><h2 class="section-title">Países</h2><ol class="bars" id="countries"></ol></section>
      <section class="block"><h2 class="section-title">Dispositivos</h2><ol class="bars" id="devices"></ol></section>
      <section class="block"><h2 class="section-title">Rutas más visitadas</h2><ol class="bars" id="paths"></ol></section>
      <section class="block"><h2 class="section-title">Desde dónde llegan</h2><ol class="bars" id="referers"></ol></section>
    </div>`;
  root.dataset.ready = "1";
}

/**
 * Renders or refreshes the traffic view.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {Promise<void>}
 */
async function render(root, query) {
  const stale = beginRender(root);
  const [data] = await Promise.all([getJson("/api/traffic", toApiParams(query)), loadMap()]);
  if (stale()) return;
  if (!root.dataset.ready) buildSkeleton(root);
  root.__state ??= { chart: createChart(root, root.querySelector("#map")) };

  const max = Math.max(1, ...data.points.map((p) => p.count));
  root.__state.chart.setOption(
    {
      tooltip: { ...tooltipStyle(), formatter: (p) => `${formatNumber(p.value[2])} peticiones` },
      geo: {
        map: "world",
        roam: true,
        top: 0,
        bottom: 0,
        itemStyle: { areaColor: "#e2e8e2", borderColor: RULE },
        emphasis: { disabled: true },
        silent: true,
      },
      series: [
        {
          type: "scatter",
          coordinateSystem: "geo",
          data: data.points.map((p) => [p.lon, p.lat, p.count]),
          symbolSize: (v) => 8 + 26 * Math.sqrt(v[2] / max),
          itemStyle: { color: "#257de0", opacity: 0.75, borderColor: PAPER, borderWidth: 1.5 },
          animationDuration: 700,
        },
      ],
    },
    false,
  );

  renderBars(root.querySelector("#countries"), data.countries, {
    name: (c) => countryName(c.country),
    value: (c) => c.requests,
    onClick: (c) => setFilters({ country: c.country }),
    onExclude: (c) => excludeValue("country", c.country),
  });
  renderBars(root.querySelector("#devices"), data.devices, {
    name: (d) => DEVICE_NAMES[d.device] ?? d.device,
    value: (d) => d.requests,
    onExclude: (d) => excludeValue("device", d.device),
  });
  renderBars(root.querySelector("#paths"), data.topPaths, {
    name: (p) => p.path,
    value: (p) => p.requests,
    onClick: (p) => setFilters({ q: p.path }, "explorer"),
    onExclude: (p) => excludeValue("path", p.path),
  });
  renderBars(root.querySelector("#referers"), data.topReferers, {
    name: (r) => r.referer,
    value: (r) => r.requests,
    onExclude: (r) => excludeValue("referer", r.referer),
  });
}

registerView("traffic", render);
