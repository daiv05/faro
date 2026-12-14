import { getJson } from "../lib/api.js";
import { INK, PAPER, axisStyle, createChart, tooltipStyle } from "../lib/charts.js";
import { escapeHtml, formatBucket, formatNumber, formatPercent } from "../lib/format.js";
import { setFilters, timeWindow, toApiParams, viewHref } from "../lib/query.js";
import { registerView } from "../lib/registry.js";

const CLASSES = [
  { key: "s2xx", name: "Correctas (2xx)", color: "#257de0" },
  { key: "s3xx", name: "Redirecciones (3xx)", color: "#00b894" },
  { key: "s4xx", name: "Error del cliente (4xx)", color: "#f2a600" },
  { key: "s5xx", name: "Error del servidor (5xx)", color: "#ec4647" },
];

const KPIS = [
  { id: "requests", label: "Peticiones" },
  { id: "uniqueIps", label: "IPs distintas" },
  { id: "errors5xx", label: "Errores del servidor" },
  { id: "errors4xx", label: "Errores del cliente" },
  { id: "blocked", label: "Bloqueadas" },
  { id: "cacheHitRatio", label: "Servido desde caché" },
];

/**
 * Builds the static skeleton of the overview.
 *
 * @param {HTMLElement} root View root.
 * @returns {void}
 */
function buildSkeleton(root) {
  root.innerHTML = `
    <dl class="kpis">
      ${KPIS.map((k) => `<div class="kpi" id="kpi-${k.id}"><dt>${k.label}</dt><dd>–</dd><small></small></div>`).join("")}
    </dl>
    <section class="hero">
      <div class="hero-head">
        <h2 class="section-title">Peticiones en el tiempo</h2>
        <div class="legend" id="legend"></div>
      </div>
      <div class="chart" id="timeline" role="img" aria-label="Peticiones por intervalo de tiempo, apiladas por clase de estado"></div>
      <p class="hint">Haz clic en una barra para acercarte a ese intervalo.</p>
    </section>
    <div class="split">
      <section>
        <h2 class="section-title">Por dominio</h2>
        <ol class="bars" id="hosts"></ol>
      </section>
      <section>
        <h2 class="section-title">Para revisar</h2>
        <ul class="attention" id="attention"></ul>
      </section>
    </div>`;
  root.dataset.ready = "1";
}

/**
 * Animates a numeric element from its previous value to a new one.
 *
 * @param {HTMLElement} el Element whose text is updated.
 * @param {number|null} value Target value.
 * @param {(n: number) => string} format Formats a number for display.
 * @returns {void}
 */
function setNumber(el, value, format) {
  const previous = Number(el.dataset.value);
  el.dataset.value = value ?? "";
  if (value === null || !Number.isFinite(previous) || matchMedia("(prefers-reduced-motion: reduce)").matches || previous === value) {
    el.textContent = value === null ? "–" : format(value);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min((now - start) / 500, 1);
    const eased = 1 - (1 - t) ** 3;
    el.textContent = format(previous + (value - previous) * eased);
    if (t < 1) requestAnimationFrame(step);
    else el.textContent = format(value);
  };
  requestAnimationFrame(step);
}

/**
 * Fills missing buckets with zeros so the timeline has no gaps.
 *
 * @param {{ bucket: number, s2xx: number, s3xx: number, s4xx: number, s5xx: number }[]} timeline Sparse buckets.
 * @param {number} bucketMs Bucket size.
 * @param {{ from: number, to: number }} window Requested window.
 * @returns {{ bucket: number, s2xx: number, s3xx: number, s4xx: number, s5xx: number }[]} Continuous buckets.
 */
function fillBuckets(timeline, bucketMs, window) {
  const byBucket = new Map(timeline.map((p) => [p.bucket, p]));
  const filled = [];
  for (let b = Math.floor(window.from / bucketMs) * bucketMs; b <= window.to; b += bucketMs) {
    filled.push(byBucket.get(b) ?? { bucket: b, s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 });
  }
  return filled;
}

/**
 * Updates the KPI strip.
 *
 * @param {HTMLElement} root View root.
 * @param {object} totals Totals from the overview API.
 * @returns {void}
 */
function updateKpis(root, totals) {
  const pct = (n) => (totals.requests ? formatPercent(n / totals.requests) : "–");
  const values = {
    requests: [totals.requests, formatNumber, ""],
    uniqueIps: [totals.uniqueIps, formatNumber, ""],
    errors5xx: [totals.errors5xx, formatNumber, `${pct(totals.errors5xx)} de las peticiones`],
    errors4xx: [totals.errors4xx, formatNumber, `${pct(totals.errors4xx)} de las peticiones`],
    blocked: [totals.blocked, formatNumber, ""],
    cacheHitRatio: [totals.cacheHitRatio === null ? null : totals.cacheHitRatio * 100, (n) => `${Math.round(n)} %`, "de lo que se puede cachear"],
  };
  for (const [id, [value, format, note]] of Object.entries(values)) {
    const kpi = root.querySelector(`#kpi-${id}`);
    setNumber(kpi.querySelector("dd"), value, format);
    kpi.querySelector("small").textContent = value === null ? "" : note;
  }
}

/**
 * Updates the status legend with per-class totals and toggle behavior.
 *
 * @param {HTMLElement} root View root.
 * @param {any} chart Timeline chart.
 * @param {{ s2xx: number, s3xx: number, s4xx: number, s5xx: number }[]} points Timeline points.
 * @returns {void}
 */
function updateLegend(root, chart, points) {
  const legend = root.querySelector("#legend");
  const hidden = new Set([...legend.querySelectorAll('[aria-pressed="false"]')].map((b) => b.dataset.name));
  legend.replaceChildren(
    ...CLASSES.map((c) => {
      const total = points.reduce((sum, p) => sum + p[c.key], 0);
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.name = c.name;
      button.setAttribute("aria-pressed", String(!hidden.has(c.name)));
      button.innerHTML = `<i style="background:${c.color}"></i>${escapeHtml(c.name)} <b>${formatNumber(total)}</b>`;
      button.addEventListener("click", () => {
        chart.dispatchAction({ type: "legendToggleSelect", name: c.name });
        button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
      });
      return button;
    }),
  );
}

/**
 * Renders the host breakdown.
 *
 * @param {HTMLElement} root View root.
 * @param {{ host: string, requests: number }[]} hosts Per-host counts.
 * @returns {void}
 */
function updateHosts(root, hosts) {
  const max = Math.max(1, ...hosts.map((h) => h.requests));
  const list = root.querySelector("#hosts");
  list.replaceChildren(
    ...hosts.slice(0, 12).map((h) => {
      const li = document.createElement("li");
      li.innerHTML = `<button type="button"><span class="bar-name">${escapeHtml(h.host)}</span><span class="bar-value">${formatNumber(h.requests)}</span><span class="bar-track"><span class="bar-fill" style="width:${(h.requests / max) * 100}%"></span></span></button>`;
      li.querySelector("button").addEventListener("click", () => setFilters({ host: h.host }));
      return li;
    }),
  );
  if (!hosts.length) list.innerHTML = '<li class="empty">Sin peticiones en este rango.</li>';
}

/**
 * Lists what deserves attention in the filtered range.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @param {object} totals Totals from the overview API.
 * @returns {void}
 */
function updateAttention(root, query, totals) {
  const items = [];
  if (totals.errors5xx > 0) {
    items.push(`<a href="${viewHref("performance", query, { status: "5xx" })}">${formatNumber(totals.errors5xx)} respuestas 5xx</a> (${formatPercent(totals.errors5xx / totals.requests)}). Revisa qué rutas fallan.`);
  }
  if (totals.errors4xx / Math.max(totals.requests, 1) > 0.1) {
    items.push(`<a href="${viewHref("performance", query, { status: "4xx" })}">${formatNumber(totals.errors4xx)} respuestas 4xx</a>, más del 10 % del tráfico.`);
  }
  if (totals.blocked > 0) {
    items.push(`<a href="${viewHref("security", query, { action: "block" })}">${formatNumber(totals.blocked)} peticiones bloqueadas</a> por reglas de seguridad.`);
  }
  if (!items.length) items.push("Sin incidencias en este rango.");
  root.querySelector("#attention").innerHTML = items.map((i) => `<li>${i}</li>`).join("");
}

/**
 * Renders or refreshes the overview.
 *
 * @param {HTMLElement} root View root.
 * @param {URLSearchParams} query Dashboard parameters.
 * @returns {Promise<void>}
 */
async function render(root, query) {
  const data = await getJson("/api/overview", toApiParams(query));
  if (!root.dataset.ready) buildSkeleton(root);
  if (!root.__state) {
    const chart = createChart(root, root.querySelector("#timeline"));
    chart.on("click", (e) => {
      const bucket = root.__state.points[e.dataIndex]?.bucket;
      if (bucket !== undefined) setFilters({ range: "custom", from: String(bucket), to: String(bucket + root.__state.bucketMs) });
    });
    root.__state = { chart, points: [], bucketMs: data.bucketMs };
  }
  const state = root.__state;
  const points = fillBuckets(data.timeline, data.bucketMs, timeWindow(query));
  state.points = points;
  state.bucketMs = data.bucketMs;

  updateKpis(root, data.totals);
  updateHosts(root, data.byHost);
  updateAttention(root, query, data.totals);

  state.chart.setOption(
    {
      animationDuration: 700,
      animationEasing: "cubicOut",
      grid: { left: 44, right: 8, top: 12, bottom: 30 },
      legend: { show: false, data: CLASSES.map((c) => c.name) },
      tooltip: {
        ...tooltipStyle(),
        trigger: "axis",
        axisPointer: { type: "shadow", shadowStyle: { color: "rgba(21,38,43,0.07)" } },
        valueFormatter: (v) => formatNumber(v),
      },
      xAxis: {
        type: "category",
        data: points.map((p) => formatBucket(p.bucket, data.bucketMs)),
        ...axisStyle(),
        splitLine: { show: false },
        axisLabel: { ...axisStyle().axisLabel, hideOverlap: true },
      },
      yAxis: { type: "value", minInterval: 1, ...axisStyle(), axisLine: { show: false } },
      series: CLASSES.map((c, i) => ({
        name: c.name,
        type: "bar",
        stack: "status",
        barCategoryGap: "22%",
        data: points.map((p) => p[c.key]),
        itemStyle: { color: c.color, borderColor: PAPER, borderWidth: 1, borderRadius: i === CLASSES.length - 1 ? [3, 3, 0, 0] : 0 },
        emphasis: { itemStyle: { borderColor: INK } },
      })),
    },
    false,
  );
  updateLegend(root, state.chart, points);
}

registerView("overview", render);
