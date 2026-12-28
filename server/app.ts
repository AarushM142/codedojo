import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { Busy, type Deps, type Vars } from "./deps";
import { HttpError, STATUS } from "./http";
import { consoleLine, logRequests, type LogLine } from "./log";
import { assignmentRoutes } from "./routes/assignments";
import { boardRoutes } from "./routes/board";
import { classRoutes } from "./routes/classes";
import { healthRoutes } from "./routes/health";
import { joinRoutes } from "./routes/join";
import { roundRoutes } from "./routes/rounds";
import { studentRoutes } from "./routes/students";

/** The guards' variables, plus the error code the log line shows. */
export type Env = { Variables: Partial<Vars> & { errorCode?: string } };

export interface AppOptions {
  /** Where request lines go. Tests pass their own. */
  log?: LogLine;
  /** The built browser app. Served for every path no API route answers. */
  dist?: string;
}

/** The policy and headers of ARCHITECTURE.md, "Security headers". The sandboxed frame inherits the policy, so it must allow inline and eval scripts. */
function securityHeaders(supabaseUrl: string): MiddlewareHandler {
  const connect = new URL(supabaseUrl).origin;
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self' ${connect}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return async (c, next) => {
    c.header("Content-Security-Policy", policy);
    c.header("Strict-Transport-Security", "max-age=31536000");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    await next();
  };
}

function reply(c: Context, status: number, code: string, message: string, retryAfterSeconds?: number) {
  const error = retryAfterSeconds === undefined ? { code, message } : { code, message, retryAfterSeconds };
  return c.json({ error }, status as ContentfulStatusCode);
}

/** Builds the whole API. Nothing here is global, so tests pass their own clock, database and engine. */
export function createApp(deps: Deps, options: AppOptions = {}): Hono<Env> {
  const app = new Hono<Env>();
  app.use("*", securityHeaders(deps.config.supabaseUrl));
  app.use("*", logRequests(options.log ?? consoleLine, () => app.routes));

  app.onError((error, c) => {
    if (error instanceof HttpError) {
      c.set("errorCode", error.code);
      return reply(c, STATUS[error.code], error.code, error.message, error.retryAfterSeconds);
    }
    if (error instanceof Busy) {
      c.set("errorCode", "busy");
      return reply(c, STATUS.busy, "busy", "The code runner is busy. Try again in a few seconds.", error.retryAfterSeconds);
    }
    // The error text can hold a connection string, so it is never sent or logged.
    c.set("errorCode", "server");
    return reply(c, STATUS.server, "server", "Something went wrong. Try again.");
  });

  app.notFound((c) => {
    c.set("errorCode", "not_found");
    return reply(c, STATUS.not_found, "not_found", "Not found.");
  });

  app.route("/api", healthRoutes(deps));
  app.route("/api", classRoutes(deps));
  app.route("/api", assignmentRoutes(deps));
  app.route("/api", studentRoutes(deps));
  app.route("/api", joinRoutes(deps));
  app.route("/api", roundRoutes(deps));
  app.route("/api", boardRoutes(deps));

  app.use("*", serveStatic({ root: options.dist ?? "dist" }));
  return app;
}
