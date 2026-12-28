import type { Context, MiddlewareHandler } from "hono";

/** Where a log line goes. Tests pass their own. */
export type LogLine = (line: string) => void;

export const consoleLine: LogLine = (line) => console.log(line);

interface Registered { method: string; path: string }

/** The pattern the request matched, such as `/api/things/:id`. Never the real path. */
export function routePattern(routes: Registered[], method: string, path: string): string {
  for (const route of routes) {
    if (route.path === "*" || (route.method !== "ALL" && route.method !== method)) continue;
    const pattern = new RegExp(`^${route.path.replace(/:[^/]+/g, "[^/]+")}$`);
    if (pattern.test(path)) return route.path;
  }
  return "unmatched";
}

/**
 * One line per request: method, route pattern, status, milliseconds and error code.
 * It never writes the URL, query, headers, body, names, addresses or code.
 */
export function logRequests(write: LogLine, registered: () => Registered[]): MiddlewareHandler {
  return async (c: Context, next) => {
    const started = performance.now();
    await next();
    const ms = Math.round(performance.now() - started);
    const route = routePattern(registered(), c.req.method, new URL(c.req.url).pathname);
    const code = c.get("errorCode") ?? "-";
    write(`${new Date().toISOString()} ${c.req.method} ${route} ${c.res.status} ${ms}ms ${code}`);
  };
}
