import { Hono } from "hono";
import type { Deps } from "../deps";

/** Empty until the slice that owns it (Rounds, A9). Already attached in app.ts. */
export function roundRoutes(_deps: Deps) {
  return new Hono();
}
