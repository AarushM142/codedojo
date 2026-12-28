import { serve } from "@hono/node-server";
import pg from "pg";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { loadConfig } from "./config";
import { createDb } from "./db";
import { createEngine } from "./engine";
import { consoleLine } from "./log";

const config = loadConfig(process.env);
const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });
// An idle connection that fails must not stop the server. The error text can hold the connection string, so it is not printed.
pool.on("error", () => consoleLine("Database connection lost. It will be retried."));

const app = createApp(
  {
    db: createDb(pool),
    auth: createAuth(config.supabaseUrl),
    engine: createEngine(),
    now: () => new Date(),
    config: {
      supabaseUrl: config.supabaseUrl,
      supabasePublishableKey: config.supabasePublishableKey,
      languages: config.languages,
      trustProxy: config.trustProxy,
      version: config.version,
    },
  },
  { log: consoleLine },
);

serve({ fetch: app.fetch, port: config.port }, (info) => consoleLine(`API listening on port ${info.port}`));
