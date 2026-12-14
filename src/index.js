import { ingestNewObjects } from "./ingest.js";

const DEFAULT_MAX_OBJECTS = 20;

export default {
  /**
   * Serves API routes; any other path falls through to a 404.
   *
   * @param {Request} request Incoming request.
   * @param {object} env Worker environment.
   * @returns {Promise<Response>} Response.
   */
  async fetch(request, env) {
    return new Response("Not found", { status: 404 });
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
