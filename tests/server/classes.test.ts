// @vitest-environment node
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { createDb } from "../../server/db";
import type { Auth, Deps, Engine } from "../../server/deps";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";
import { explore, makeRound } from "../../src/engine/core";
import { direct } from "../engine/direct";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const CODE_RE = /^[A-HJKMNP-Z2-9]{6}$/;
const RETURN_RE = /^[A-HJKMNP-Z2-9]{10}$/;

const auth: Auth = {
  instructor: async (token) => (token === "token-a" ? { id: A } : token === "token-b" ? { id: B } : null),
};
const realEngine: Engine = {
  explore: (program) => explore(direct, program),
  makeRound: (program, asked) => makeRound(direct, program, asked),
  healthy: async () => true,
};

let db: TestDb;
let clock = new Date("2026-12-28T12:00:00Z");
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await newTestDb();
  await createBrowserRoles(db.pool);
  await migrate(db.pool);
}, 120000);
afterAll(async () => { await db?.close(); });

beforeEach(() => {
  clock = new Date("2026-12-28T12:00:00Z");
  const deps: Deps = {
    db: createDb(db.pool),
    auth,
    engine: realEngine,
    now: () => clock,
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "test" },
  };
  app = createApp(deps);
});

function send(method: string, path: string, token: string | null, json?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (json !== undefined) headers["content-type"] = "application/json";
  return app.request(path, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) });
}

async function makeClass(name = "Period 3", token = "token-a") {
  const res = await send("POST", "/api/classes", token, { name });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; joinCode: string; name: string };
}

async function addStudent(classId: string, name = "Ann") {
  const { rows } = await db.pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, $2, lower($2), $3) returning id",
    [classId, name, createHash("sha256").update(name + Math.random()).digest("hex")],
  );
  return rows[0].id;
}

describe("sign-in on instructor routes, AC-1.5", () => {
  it("refuses a missing token and a student's token with 401 sign_in", async () => {
    for (const token of [null, "student-token"]) {
      const res = await send("GET", "/api/classes", token);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("sign_in");
    }
  });
});

describe("classes, AC-1.2", () => {
  it("creates, lists, renames, archives, unarchives and deletes a class", async () => {
    const created = await send("POST", "/api/classes", "token-a", { name: "  Period 3  " });
    expect(created.status).toBe(201);
    const cls = await created.json();
    expect(cls).toMatchObject({ name: "Period 3", archived: false, counts: { assignments: 0, students: 0, rounds: 0 } });
    expect(cls.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);

    const list = await (await send("GET", "/api/classes", "token-a")).json();
    expect(list.classes.map((c: { id: string }) => c.id)).toContain(cls.id);

    const renamed = await send("PATCH", `/api/classes/${cls.id}`, "token-a", { name: "Period 4" });
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).name).toBe("Period 4");

    const archived = await send("PATCH", `/api/classes/${cls.id}`, "token-a", { archived: true });
    expect((await archived.json()).archived).toBe(true);
    const back = await send("PATCH", `/api/classes/${cls.id}`, "token-a", { archived: false });
    expect((await back.json()).archived).toBe(false);

    const removed = await send("DELETE", `/api/classes/${cls.id}`, "token-a");
    expect(removed.status).toBe(204);
    const gone = await send("GET", `/api/classes/${cls.id}`, "token-a");
    expect(gone.status).toBe(404);
  });

  it("counts what a delete will remove, and a delete removes the students, code and answers", async () => {
    const cls = await makeClass("Doomed");
    const { rows: asg } = await db.pool.query<{ id: string }>(
      "insert into app.assignments (class_id, title, lang, calls) values ($1, 'Task', 'js', array['f(1)', 'f(2)']) returning id",
      [cls.id],
    );
    const studentId = await addStudent(cls.id);
    await db.pool.query(
      "insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size) values ($1, $2, gen_random_uuid(), 1, 'used_up', 'x', '[]', 0)",
      [asg[0].id, studentId],
    );

    const before = (await (await send("GET", `/api/classes/${cls.id}`, "token-a")).json());
    expect(before.counts).toEqual({ assignments: 1, students: 1, rounds: 1 });

    expect((await send("DELETE", `/api/classes/${cls.id}`, "token-a")).status).toBe(204);
    const left = await db.pool.query<{ n: number }>(
      `select (select count(*)::int from app.students where class_id = $1)
            + (select count(*)::int from app.assignments where class_id = $1)
            + (select count(*)::int from app.rounds where assignment_id = $2)
            + (select count(*)::int from app.classes where join_code = $3) as n`,
      [cls.id, asg[0].id, cls.joinCode],
    );
    expect(left.rows[0].n).toBe(0);
  });

  it("refuses a missing, blank, too long or extra-field body with 400 bad_request", async () => {
    for (const body of [{}, { name: "   " }, { name: "x".repeat(81) }, { name: "Ok", extra: 1 }]) {
      const res = await send("POST", "/api/classes", "token-a", body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect((await res.json()).error.code).toBe("bad_request");
    }
  });

  it("answers 404 not_found for a class id that is not an id", async () => {
    const res = await send("GET", "/api/classes/not-an-id", "token-a");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });
});

describe("join codes, AC-1.3", () => {
  it("gives every class a 6-character code with no look-alikes, and no two the same", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const cls = await makeClass(`Class ${i}`);
      expect(cls.joinCode).toMatch(CODE_RE);
      expect(cls.joinCode).not.toMatch(/[0OI1L]/);
      codes.add(cls.joinCode);
    }
    expect(codes.size).toBe(40);
  });

  it("replacing the code gives a new one and the old one stops matching a class", async () => {
    const cls = await makeClass("Swap");
    const res = await send("PATCH", `/api/classes/${cls.id}`, "token-a", { newJoinCode: true });
    expect(res.status).toBe(200);
    const next = (await res.json()).joinCode as string;
    expect(next).toMatch(CODE_RE);
    expect(next).not.toBe(cls.joinCode);
    const { rows } = await db.pool.query<{ n: number }>("select count(*)::int as n from app.classes where join_code = $1", [cls.joinCode]);
    expect(rows[0].n).toBe(0);
  });
});

describe("students, AC-2.3", () => {
  it("issues a return code of 10 characters, valid 10 minutes, and a new one replaces the old", async () => {
    const cls = await makeClass("Returns");
    const studentId = await addStudent(cls.id, "Ben");

    const first = await send("POST", `/api/students/${studentId}/return-code`, "token-a");
    expect(first.status).toBe(201);
    const one = await first.json();
    expect(one.code).toMatch(RETURN_RE);
    expect(one.expiresAt).toBe("2026-12-28T12:10:00.000Z");

    const second = await send("POST", `/api/students/${studentId}/return-code`, "token-a");
    const two = await second.json();
    expect(two.code).not.toBe(one.code);

    const { rows } = await db.pool.query<{ code_hash: string }>("select code_hash from app.return_codes where student_id = $1", [studentId]);
    expect(rows.length).toBe(1);
    expect(rows[0].code_hash).toBe(createHash("sha256").update(two.code).digest("hex"));
  });

  it("removes a student, and their stored token no longer matches anything", async () => {
    const cls = await makeClass("Removals");
    const studentId = await addStudent(cls.id, "Cy");
    await db.pool.query("update app.students set token_hash = 'known-token-hash' where id = $1", [studentId]);

    expect((await send("DELETE", `/api/students/${studentId}`, "token-a")).status).toBe(204);
    const { rows } = await db.pool.query<{ n: number }>("select count(*)::int as n from app.students where token_hash = 'known-token-hash'");
    expect(rows[0].n).toBe(0);
  });
});
