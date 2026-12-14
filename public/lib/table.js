/**
 * Renders a simple data table.
 *
 * @param {HTMLElement} el Container element that receives the table.
 * @param {{ label: string, html: (row: any) => string, align?: "right" }[]} columns Column definitions; `html` must return escaped markup.
 * @param {any[]} rows Data rows.
 * @param {string} emptyText Text shown when there are no rows.
 * @returns {void}
 */
export function renderTable(el, columns, rows, emptyText) {
  if (!rows.length) {
    el.innerHTML = `<p class="empty">${emptyText}</p>`;
    return;
  }
  const head = columns.map((c) => `<th scope="col"${c.align ? ` class="${c.align}"` : ""}>${c.label}</th>`).join("");
  const body = rows
    .map((row) => `<tr>${columns.map((c) => `<td${c.align ? ` class="${c.align}"` : ""}>${c.html(row)}</td>`).join("")}</tr>`)
    .join("");
  el.innerHTML = `<table class="table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}
