import { Hono } from "hono";
import type { Deps } from "../deps";

/** Empty until the slice that owns it (Board, A11). Already attached in app.ts. */
export function boardRoutes(_deps: Deps) {
  return new Hono();
}
