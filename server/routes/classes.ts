import { randomInt } from "node:crypto";
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AssignmentInfo, ClassDetail, ClassInfo } from "../../src/class/api";
import type { Deps, Vars } from "../deps";
import { body, fail, requireInstructor } from "../http";

/** Join codes and return codes use these 31 characters: no 0, O, 1, I or L. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function randomCode(length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

/** Anything that is not an id is "not found", the same as an id that belongs to nobody. */
export function idOf(raw: string): string {
  if (!UUID.test(raw)) fail("not_found", "Not found.");
  return raw;
}

export function instructorOf(c: Context<{ Variables: Partial<Vars> }>): string {
  const who = c.get("instructor");
  if (!who) fail("sign_in", "Sign in again to continue.");
  return who.id;
}

export function iso(value: unknown): string {
  return new Date(value as string | Date).toISOString();
}

export function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string }).code === "23505";
}

const NAME = z.string().trim().min(1).max(80);
const CreateClass = z.object({ name: NAME });
const ChangeClass = z.object({
  name: NAME.optional(),
  archived: z.boolean().optional(),
  newJoinCode: z.literal(true).optional(),
});

/** Every class with its counts. Used for the list and for one class. */
const CLASS_INFO = `select c.id, c.name, c.join_code, c.archived_at, c.created_at,
  (select count(*)::int from app.assignments a where a.class_id = c.id) as assignments,
  (select count(*)::int from app.students s where s.class_id = c.id) as students,
  (select count(*)::int from app.rounds r join app.assignments a on a.id = r.assignment_id where a.class_id = c.id) as rounds
  from app.classes c`;

interface ClassRow {
  id: string; name: string; join_code: string; archived_at: Date | null; created_at: Date;
  assignments: number; students: number; rounds: number;
}

export function toClassInfo(row: ClassRow): ClassInfo {
  return {
    id: row.id, name: row.name, joinCode: row.join_code, archived: row.archived_at !== null,
    createdAt: iso(row.created_at),
    counts: { assignments: row.assignments, students: row.students, rounds: row.rounds },
  };
}

/** The class, if this instructor owns it. Anyone else gets the same not_found. */
export async function ownedClass(deps: Deps, owner: string, id: string): Promise<ClassRow> {
  const rows = await deps.db.query<ClassRow>(`${CLASS_INFO} where c.id = $1 and c.owner_id = $2`, [id, owner]);
  if (!rows[0]) fail("not_found", "Not found.");
  return rows[0];
}

/** Every assignment column the API shows, plus whether a student has started it. */
export const ASSIGNMENT_INFO = `select a.id, a.class_id, a.title, a.instructions, a.lang, a.calls, a.closes_at, a.created_at,
  exists (select 1 from app.rounds r where r.assignment_id = a.id) as started
  from app.assignments a`;

export interface AssignmentRow {
  id: string; class_id: string; title: string; instructions: string; lang: "js" | "python"; calls: string[];
  closes_at: Date | null; created_at: Date; started: boolean;
}

export function toAssignmentInfo(row: AssignmentRow, now: Date): AssignmentInfo {
  const closesAt = row.closes_at === null ? null : iso(row.closes_at);
  return {
    id: row.id, classId: row.class_id, title: row.title, instructions: row.instructions, lang: row.lang,
    calls: row.calls, closesAt, createdAt: iso(row.created_at),
    closed: closesAt !== null && new Date(closesAt) <= now,
    locked: row.started,
  };
}

/** Tries a random join code, and another if it is taken. Gives up after five tries. */
export async function saveWithFreshCode(attempt: (code: string) => Promise<void>): Promise<void> {
  for (let tries = 0; tries < 5; tries++) {
    try {
      await attempt(randomCode(6));
      return;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  fail("server", "Something went wrong. Try again.");
}

export function classRoutes(deps: Deps) {
  const app = new Hono<{ Variables: Partial<Vars> }>();
  const guard = requireInstructor(deps.auth);

  app.get("/classes", guard, async (c) => {
    const owner = instructorOf(c);
    const rows = await deps.db.query<ClassRow>(`${CLASS_INFO} where c.owner_id = $1 order by c.created_at desc`, [owner]);
    return c.json({ classes: rows.map(toClassInfo) });
  });

  app.post("/classes", guard, async (c) => {
    const owner = instructorOf(c);
    const input = await body(CreateClass)(c);
    let id = "";
    await saveWithFreshCode(async (code) => {
      const rows = await deps.db.query<{ id: string }>(
        "insert into app.classes (owner_id, name, join_code) values ($1, $2, $3) returning id",
        [owner, input.name, code],
      );
      id = rows[0].id;
    });
    const cls = await ownedClass(deps, owner, id);
    return c.json(toClassInfo(cls), 201);
  });

  app.get("/classes/:id", guard, async (c) => {
    const owner = instructorOf(c);
    const cls = await ownedClass(deps, owner, idOf(c.req.param("id")));
    const assignments = await deps.db.query<AssignmentRow>(
      `${ASSIGNMENT_INFO} where a.class_id = $1 order by a.created_at desc`, [cls.id],
    );
    const students = await deps.db.query<{ id: string; name: string; created_at: Date }>(
      "select id, name, created_at from app.students where class_id = $1 order by name_key", [cls.id],
    );
    const now = deps.now();
    const detail: ClassDetail = {
      ...toClassInfo(cls),
      assignments: assignments.map((row) => toAssignmentInfo(row, now)),
      students: students.map((s) => ({ id: s.id, name: s.name, joinedAt: iso(s.created_at) })),
    };
    return c.json(detail);
  });

  app.patch("/classes/:id", guard, async (c) => {
    const owner = instructorOf(c);
    const id = idOf(c.req.param("id"));
    await ownedClass(deps, owner, id);
    const input = await body(ChangeClass)(c);
    const update = async (code: string | null) => {
      const sets: string[] = [];
      const values: unknown[] = [];
      const set = (column: string, value: unknown) => {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      };
      if (input.name !== undefined) set("name", input.name);
      if (input.archived !== undefined) set("archived_at", input.archived ? deps.now() : null);
      if (code !== null) set("join_code", code);
      if (sets.length === 0) return;
      values.push(id, owner);
      await deps.db.query(
        `update app.classes set ${sets.join(", ")} where id = $${values.length - 1} and owner_id = $${values.length}`,
        values,
      );
    };
    // A new code replaces the old one, so the old one stops matching this class.
    if (input.newJoinCode) await saveWithFreshCode((code) => update(code));
    else await update(null);
    const cls = await ownedClass(deps, owner, id);
    return c.json(toClassInfo(cls));
  });

  app.delete("/classes/:id", guard, async (c) => {
    const owner = instructorOf(c);
    const id = idOf(c.req.param("id"));
    const rows = await deps.db.query<{ id: string }>("delete from app.classes where id = $1 and owner_id = $2 returning id", [id, owner]);
    if (!rows[0]) fail("not_found", "Not found.");
    return c.body(null, 204);
  });

  return app;
}
