// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";

const TABLES = ["answers", "assignments", "classes", "join_misses", "return_codes", "rounds", "students"];

let db: TestDb;
beforeAll(async () => {
  db = await newTestDb();
  await createBrowserRoles(db.pool);
  await migrate(db.pool);
}, 120000);
afterAll(async () => { await db?.close(); });

/** Makes a class, an assignment and a student, and returns their ids. */
async function fixture(pool: TestDb["pool"]) {
  const cls = await pool.query<{ id: string }>(
    "insert into app.classes (owner_id, name, join_code) values (gen_random_uuid(), 'Class', $1) returning id",
    [randomCode()],
  );
  const classId = cls.rows[0].id;
  const asg = await pool.query<{ id: string }>(
    "insert into app.assignments (class_id, title, lang, calls) values ($1, 'Task', 'js', array['f(1)', 'f(2)']) returning id",
    [classId],
  );
  const stu = await pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Ann', 'ann', gen_random_uuid()::text) returning id",
    [classId],
  );
  return { classId, assignmentId: asg.rows[0].id, studentId: stu.rows[0].id };
}

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomCode(): string {
  let out = "";
  for (let i = 0; i < 6; i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return out;
}

async function expectDbError(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.then(() => null, (e: { code?: string }) => e);
  expect(error?.code).toBe(code);
}

describe("class release migration", () => {
  it("applies to an empty Postgres and creates every table in schema app", async () => {
    const { rows } = await db.pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'app' order by tablename",
    );
    expect(rows.map((r) => r.tablename)).toEqual(TABLES);
  });

  it("turns row level security on for every table and adds no policies", async () => {
    const rls = await db.pool.query<{ relname: string; relrowsecurity: boolean }>(
      "select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind = 'r'",
    );
    expect(rls.rows.length).toBe(TABLES.length);
    expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);
    const policies = await db.pool.query("select 1 from pg_policies where schemaname = 'app'");
    expect(policies.rows.length).toBe(0);
  });

  it("refuses the browser roles anon and authenticated with permission denied", async () => {
    for (const role of ["anon", "authenticated"]) {
      const client = await db.pool.connect();
      try {
        await client.query("begin");
        await client.query(`set local role ${role}`);
        await expectDbError(client.query("select 1 from app.classes"), "42501");
        await client.query("rollback");
      } finally {
        client.release();
      }
    }
  });

  it("refuses rows that break the database checks", async () => {
    await expectDbError(
      db.pool.query("insert into app.classes (owner_id, name, join_code) values (gen_random_uuid(), 'x', 'O0O0O0')"),
      "23514",
    );
    await expectDbError(
      db.pool.query("insert into app.classes (owner_id, name, join_code) values (gen_random_uuid(), '', 'ABCDEF')"),
      "23514",
    );
    const { classId } = await fixture(db.pool);
    await expectDbError(
      db.pool.query("insert into app.assignments (class_id, title, lang, calls) values ($1, 't', 'ruby', array['a','b'])", [classId]),
      "23514",
    );
    await expectDbError(
      db.pool.query("insert into app.assignments (class_id, title, lang, calls) values ($1, 't', 'js', array['a'])", [classId]),
      "23514",
    );
    await expectDbError(
      db.pool.query("insert into app.assignments (class_id, title, lang, calls) values ($1, 't', 'js', array['a','b','c','d','e','f'])", [classId]),
      "23514",
    );
  });

  it("holds one open round for each student and assignment", async () => {
    const { assignmentId, studentId } = await fixture(db.pool);
    const insert = (n: number) => db.pool.query(
      `insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size)
       values ($1, $2, gen_random_uuid(), $3, 'ready', 'code', '[{},{}]'::jsonb, 2)`,
      [assignmentId, studentId, n],
    );
    await insert(1);
    await expectDbError(insert(2), "23505");
  });

  it("has the indexes the design names, with the open-round index unique and partial", async () => {
    const { rows } = await db.pool.query<{ indexname: string; indexdef: string }>(
      "select indexname, indexdef from pg_indexes where schemaname = 'app'",
    );
    const byName = new Map(rows.map((r) => [r.indexname, r.indexdef]));
    for (const name of ["classes_owner", "assignments_class", "join_misses_who", "join_misses_at", "rounds_student"]) {
      expect(byName.has(name), name).toBe(true);
    }
    const open = byName.get("rounds_one_open") ?? "";
    expect(open).toContain("UNIQUE");
    expect(open).toContain("WHERE");
  });

  it("stores one answer when two answers to one question arrive at the same moment, 200 times", async () => {
    const { assignmentId, studentId } = await fixture(db.pool);
    for (let i = 0; i < 200; i++) {
      const round = await db.pool.query<{ id: string }>(
        `insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size, opened_at)
         values ($1, $2, gen_random_uuid(), $3, 'asking', 'code', '[{},{}]'::jsonb, 2, now()) returning id`,
        [assignmentId, studentId, i + 1],
      );
      const roundId = round.rows[0].id;
      const send = (chosen: string[], seconds: number) => db.pool.query(
        `insert into app.answers (round_id, idx, chosen, is_right, seconds, timed_out)
         values ($1, 0, $2, true, $3, false) on conflict (round_id, idx) do nothing`,
        [roundId, chosen, seconds],
      );
      await Promise.all([send(["a"], 5), send(["b"], 9)]);
      const stored = await db.pool.query<{ chosen: string[] }>(
        "select chosen from app.answers where round_id = $1 and idx = 0", [roundId],
      );
      expect(stored.rows.length).toBe(1);
      expect(["a", "b"]).toContain(stored.rows[0].chosen[0]);
      const seen = await Promise.all([1, 2].map(() => db.pool.query<{ chosen: string[] }>(
        "select chosen from app.answers where round_id = $1 and idx = 0", [roundId],
      )));
      for (const s of seen) expect(s.rows[0].chosen).toEqual(stored.rows[0].chosen);
      await db.pool.query("update app.rounds set status = 'left' where id = $1", [roundId]);
    }
  }, 120000);
});
