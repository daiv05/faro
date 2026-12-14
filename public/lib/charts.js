import { onDispose } from "./registry.js";

export const INK = "#15262b";
export const INK_2 = "#4a5d64";
export const RULE = "#c7d0ca";
export const PAPER = "#eef1ec";

/**
 * Creates an SVG-rendered ECharts instance that resizes with its container and is disposed with the view.
 *
 * @param {HTMLElement} root View root that owns the chart.
 * @param {HTMLElement} el Chart container.
 * @returns {any} ECharts instance.
 */
export function createChart(root, el) {
  const chart = echarts.init(el, null, { renderer: "svg" });
  const observer = new ResizeObserver(() => chart.resize());
  observer.observe(el);
  onDispose(root, () => {
    observer.disconnect();
    chart.dispose();
  });
  return chart;
}

/**
 * Base axis styling shared by all charts: recessive rules, ink labels.
 *
 * @returns {{ axisLine: object, axisTick: object, axisLabel: object, splitLine: object }} Axis style fragments.
 */
export function axisStyle() {
  return {
    axisLine: { lineStyle: { color: RULE } },
    axisTick: { show: false },
    axisLabel: { color: INK_2, fontFamily: "Atkinson Hyperlegible Next, sans-serif", fontSize: 12 },
    splitLine: { lineStyle: { color: RULE, type: "dashed", opacity: 0.7 } },
  };
}

/**
 * Tooltip styling shared by all charts.
 *
 * @returns {object} ECharts tooltip options.
 */
export function tooltipStyle() {
  return {
    backgroundColor: PAPER,
    borderColor: INK,
    borderWidth: 1,
    padding: [8, 12],
    textStyle: { color: INK, fontFamily: "Atkinson Hyperlegible Next, sans-serif", fontSize: 13 },
    extraCssText: "box-shadow:none;border-radius:4px;",
  };
}
