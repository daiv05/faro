import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import worker from "../src/index.js";

describe("deployment lock", () => {
  it("answers 503 on every API route while LOCKED is 1", async () => {
    for (const path of ["/api/overview", "/api/requests", "/api/requests/abc"]) {
      const res = await worker.fetch(new Request(`https://x.test${path}`), { ...env, LOCKED: "1" });
      expect(res.status).toBe(503);
    }
  });

  it("serves the API normally when LOCKED is not set", async () => {
    const res = await worker.fetch(new Request("https://x.test/api/overview"), env);
    expect(res.status).toBe(200);
  });
});
