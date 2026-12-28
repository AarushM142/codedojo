import { Hono } from "hono";
import type { Deps } from "../deps";

/** Empty until the slice that owns it (Students, A6 and A8). Already attached in app.ts. */
export function studentRoutes(_deps: Deps) {
  return new Hono();
}
