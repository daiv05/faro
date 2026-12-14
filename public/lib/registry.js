const views = new Map();

/**
 * Registers a view renderer.
 *
 * @param {string} name View name used in the hash route.
 * @param {(root: HTMLElement, query: URLSearchParams) => Promise<void>} render Renders or refreshes the view; it must be safe to call repeatedly on the same root.
 * @returns {void}
 */
export function registerView(name, render) {
  views.set(name, render);
}

/**
 * Looks up a registered view renderer.
 *
 * @param {string} name View name.
 * @returns {((root: HTMLElement, query: URLSearchParams) => Promise<void>)|undefined} Renderer.
 */
export function getView(name) {
  return views.get(name);
}

/**
 * Registers a cleanup function that runs when the view is replaced.
 *
 * @param {HTMLElement} root View root element.
 * @param {() => void} fn Cleanup callback.
 * @returns {void}
 */
export function onDispose(root, fn) {
  (root.__dispose ??= []).push(fn);
}

/**
 * Runs and clears the cleanup functions registered on a view root.
 *
 * @param {HTMLElement} root View root element.
 * @returns {void}
 */
export function disposeView(root) {
  for (const fn of root.__dispose ?? []) fn();
  root.__dispose = [];
  root.__state = undefined;
  root.__disposed = true;
}

/**
 * Marks the start of a render and returns a check that reports whether a newer render started or the view was disposed since.
 *
 * @param {HTMLElement} root View root.
 * @returns {() => boolean} True when the current render is obsolete and must not touch the DOM.
 */
export function beginRender(root) {
  const stamp = (root.__stamp = (root.__stamp ?? 0) + 1);
  return () => root.__stamp !== stamp || root.__disposed === true;
}
