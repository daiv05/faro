import { overview } from "./api/overview.js";
import { performance } from "./api/performance.js";
import { requestDetail, requests } from "./api/requests.js";
import { security } from "./api/security.js";
import { traffic } from "./api/traffic.js";
import { ingestNewObjects } from "./ingest.js";

const DEFAULT_MAX_OBJECTS = 20;

const API_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

const ROUTES = {
  "/api/overview": overview,
  "/api/traffic": traffic,
  "/api/security": security,
  "/api/performance": performance,
  "/api/requests": requests,
};

export default {
  /**
   * Serves API routes; any other path falls through to a 404.
   *
   * @param {Request} request Incoming request.
   * @param {{ DB: D1Database, LOCKED?: string }} env Worker environment; `LOCKED=1` makes every API route answer 503.
   * @returns {Promise<Response>} Response.
   */
  async fetch(request, env) {
    if (env.LOCKED === "1") return new Response("Locked", { status: 503 });
    const url = new URL(request.url);
    const detail = /^\/api\/requests\/([\w-]+)$/.exec(url.pathname);
    if (detail) {
      const record = await requestDetail(env, detail[1], url.searchParams.get("zone") ?? undefined);
      return record ? Response.json(record, { headers: API_HEADERS }) : new Response("Not found", { status: 404 });
    }
    const handler = ROUTES[url.pathname];
    if (!handler) return new Response("Not found", { status: 404 });
    return Response.json(await handler(env, url.searchParams), { headers: API_HEADERS });
  },

  /**
   * Ingests new log objects on every cron trigger.
   *
   * @param {ScheduledController} controller Cron trigger metadata.
   * @param {{ DB: D1Database, LOGS: R2Bucket, INGEST_MAX_OBJECTS?: string }} env Worker environment.
   * @param {ExecutionContext} ctx Execution context.
   * @returns {Promise<void>}
   */
  async scheduled(controller, env, ctx) {
    const max = Number(env.INGEST_MAX_OBJECTS) || DEFAULT_MAX_OBJECTS;
    ctx.waitUntil(ingestNewObjects(env, max));
  },
};
