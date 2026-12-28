import { Hono } from "hono";
import type { Deps } from "../deps";
import { python } from "../python";

/** GET /api/health (AC-8.4) and GET /api/config. Both are public. */
export function healthRoutes(deps: Deps) {
  const app = new Hono();
  app.get("/health", async (c) => {
    const database = await deps.db.query("select 1").then(() => true, () => false);
    const runner = await deps.engine.healthy().then((up) => up, () => false);
    const ok = database && runner;
    return c.json({ ok, database, runner, version: deps.config.version }, ok ? 200 : 503);
  });
  app.get("/config", (c) => c.json({
    supabaseUrl: deps.config.supabaseUrl,
    supabasePublishableKey: deps.config.supabasePublishableKey,
    // Python is listed only when server/python.ts has it (F6).
    languages: deps.config.languages.filter((lang) => lang !== "python" || python !== null),
  }));
  return app;
}
