import { Hono } from "hono";
import type { Deps } from "../deps";

/** Empty until the slice that owns it (Classes, A6). Already attached in app.ts. */
export function classRoutes(_deps: Deps) {
  return new Hono();
}
