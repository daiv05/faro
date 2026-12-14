/**
 * Fetches JSON from the dashboard API.
 *
 * @param {string} path API path such as `/api/overview`.
 * @param {URLSearchParams} params Query parameters.
 * @returns {Promise<any>} Parsed response body.
 * @throws {Error} When the response is not successful.
 */
export async function getJson(path, params) {
  const response = await fetch(`${path}?${params}`);
  if (!response.ok) throw new Error(`${path} respondió ${response.status}`);
  return response.json();
}
