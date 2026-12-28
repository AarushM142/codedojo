import { Hono } from "hono";
import type { Deps } from "../deps";

/** Empty until the slice that owns it (Assignments and POST /api/try, A6). Already attached in app.ts. */
export function assignmentRoutes(_deps: Deps) {
  return new Hono();
}
