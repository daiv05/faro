import { escapeHtml, formatNumber } from "./format.js";

/**
 * Renders a ranked list with proportional bars into an ordered list element.
 *
 * @param {HTMLElement} list Target `ol` element.
 * @param {any[]} items Rows to show, already ranked.
 * @param {{ name: (item: any) => string, value: (item: any) => number, onClick?: (item: any) => void, onExclude?: (item: any) => void, color?: string, limit?: number }} options Accessors and behavior; `onExclude` adds an exclude button to each row.
 * @returns {void}
 */
export function renderBars(list, items, { name, value, onClick, onExclude, color = "var(--s-2xx)", limit = 12 }) {
  const shown = items.slice(0, limit);
  const max = Math.max(1, ...shown.map(value));
  if (!shown.length) {
    list.innerHTML = '<li class="empty">Sin datos en este rango.</li>';
    return;
  }
  list.replaceChildren(
    ...shown.map((item) => {
      const li = document.createElement("li");
      const tag = onClick ? "button" : "div";
      li.innerHTML = `<${tag} ${onClick ? 'type="button"' : 'class="static"'}><span class="bar-name">${escapeHtml(name(item))}</span><span class="bar-value">${formatNumber(value(item))}</span><span class="bar-track"><span class="bar-fill" style="width:${(value(item) / max) * 100}%;background:${color}"></span></span></${tag}>`;
      if (onClick) li.querySelector("button").addEventListener("click", () => onClick(item));
      if (onExclude) {
        const exclude = document.createElement("button");
        exclude.type = "button";
        exclude.className = "exclude";
        exclude.textContent = "Excluir";
        exclude.setAttribute("aria-label", `Excluir ${name(item)}`);
        exclude.addEventListener("click", () => onExclude(item));
        li.append(exclude);
      }
      return li;
    }),
  );
}
