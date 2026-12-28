import { createHash } from "node:crypto";
import { Hono } from "hono";
import type { ReturnCode } from "../../src/class/api";
import type { Deps, Vars } from "../deps";
import { fail, requireInstructor } from "../http";
import { idOf, instructorOf, iso, randomCode } from "./classes";

const RETURN_CODE_MINUTES = 10;

/** The stored hash of a return code. A8 hashes the code the student types the same way to find it. */
export function hashReturnCode(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}

/** Instructor routes for students: a return code, and removing a student. Both check the class is theirs. */
export function studentRoutes(deps: Deps) {
  const app = new Hono<{ Variables: Partial<Vars> }>();
  const guard = requireInstructor(deps.auth);

  app.post("/students/:id/return-code", guard, async (c) => {
    const owner = instructorOf(c);
    const id = idOf(c.req.param("id"));
    const owned = await deps.db.query<{ id: string }>(
      "select s.id from app.students s join app.classes cl on cl.id = s.class_id where s.id = $1 and cl.owner_id = $2",
      [id, owner],
    );
    if (!owned[0]) fail("not_found", "Not found.");
    // A new code replaces the old one, so the old one stops working at once.
    const code = randomCode(10);
    const expiresAt = new Date(deps.now().getTime() + RETURN_CODE_MINUTES * 60 * 1000);
    await deps.db.query(
      `insert into app.return_codes (student_id, code_hash, expires_at, used_at) values ($1, $2, $3, null)
       on conflict (student_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, used_at = null`,
      [id, hashReturnCode(code), expiresAt],
    );
    const reply: ReturnCode = { code, expiresAt: iso(expiresAt) };
    return c.json(reply, 201);
  });

  app.delete("/students/:id", guard, async (c) => {
    const owner = instructorOf(c);
    const id = idOf(c.req.param("id"));
    const rows = await deps.db.query<{ id: string }>(
      `delete from app.students s using app.classes cl
       where s.id = $1 and cl.id = s.class_id and cl.owner_id = $2 returning s.id`,
      [id, owner],
    );
    if (!rows[0]) fail("not_found", "Not found.");
    return c.body(null, 204);
  });

  return app;
}
