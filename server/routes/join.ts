import { Hono } from "hono";
import type { Deps } from "../deps";

/** Empty until the slice that owns it (Joining, A8). Already attached in app.ts. */
export function joinRoutes(_deps: Deps) {
  return new Hono();
}
