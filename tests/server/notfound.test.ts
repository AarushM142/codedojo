// @vitest-environment node
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { createDb } from "../../server/db";
import type { Auth, Deps, Engine } from "../../server/deps";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";
import { explore, makeRound } from "../../src/engine/core";
import { direct } from "../engine/direct";
import { samples } from "../../src/samples";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const auth: Auth = {
  instructor: async (token) => (token === "token-a" ? { id: A } : token === "token-b" ? { id: B } : null),
};
const engine: Engine = {
  explore: (program) => explore(direct, program),
  makeRound: (program, asked) => makeRound(direct, program, asked),
  healthy: async () => true,
};

/** Every instructor route of A6, with the method and the path as the app registers it. */
const A6_ROUTES: [string, string][] = [
  ["GET", "/api/classes"],
  ["POST", "/api/classes"],
  ["GET", "/api/classes/:id"],
  ["PATCH", "/api/classes/:id"],
  ["DELETE", "/api/classes/:id"],
  ["POST", "/api/try"],
  ["POST", "/api/classes/:id/assignments"],
  ["PATCH", "/api/assignments/:id"],
  ["POST", "/api/students/:id/return-code"],
  ["DELETE", "/api/students/:id"],
];

let db: TestDb;
let app: ReturnType<typeof createApp>;
let classId = "";
let assignmentId = "";
let studentId = "";
let roundStudentId = "";

beforeAll(async () => {
  db = await newTestDb();
  await createBrowserRoles(db.pool);
  await migrate(db.pool);
  const deps: Deps = {
    db: createDb(db.pool),
    auth,
    engine,
    now: () => new Date("2026-12-28T12:00:00Z"),
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "test" },
  };
  app = createApp(deps);
  // Instructor A owns everything here. Instructor B is the stranger.
  const cls = await db.pool.query<{ id: string }>(
    "insert into app.classes (owner_id, name, join_code) values ($1, 'A class', 'ABCDEF') returning id", [A],
  );
  classId = cls.rows[0].id;
  const asg = await db.pool.query<{ id: string }>(
    "insert into app.assignments (class_id, title, lang, calls) values ($1, 'Task', 'js', array['f(1)', 'f(2)']) returning id", [classId],
  );
  assignmentId = asg.rows[0].id;
  const stu = await db.pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Ann', 'ann', $2) returning id",
    [classId, createHash("sha256").update("ann-token").digest("hex")],
  );
  studentId = stu.rows[0].id;
  const other = await db.pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Bo', 'bo', $2) returning id",
    [classId, createHash("sha256").update("bo-token").digest("hex")],
  );
  roundStudentId = other.rows[0].id;
}, 120000);
afterAll(async () => { await db?.close(); });

function pathFor(route: string): string {
  return route
    .replace(":id/assignments", `${classId}/assignments`)
    .replace("/api/classes/:id", `/api/classes/${classId}`)
    .replace("/api/assignments/:id", `/api/assignments/${assignmentId}`)
    .replace("/api/students/:id/return-code", `/api/students/${studentId}/return-code`)
    .replace("/api/students/:id", `/api/students/${studentId}`);
}

function bodyFor(method: string, path: string): string | undefined {
  if (method === "GET" || method === "DELETE") return undefined;
  if (path.endsWith("/assignments")) {
    return JSON.stringify({ title: "Nope", instructions: "", lang: "js", calls: samples[0].calls, closesAt: null, model: samples[0].code });
  }
  if (path.startsWith("/api/students/")) return undefined;
  return JSON.stringify({ name: "Renamed", title: "Renamed" });
}

describe("a stranger gets not_found on every endpoint, AC-1.5", () => {
  it("the route list has every A6 route registered", () => {
    for (const [method, path] of A6_ROUTES) {
      expect(app.routes.some((r) => r.method === method && r.path === path), `${method} ${path}`).toBe(true);
    }
  });

  it("the route list has no other class, assignment, student or try route that this test does not walk", () => {
    const known = new Set(A6_ROUTES.map(([m, p]) => `${m} ${p}`));
    const mine = app.routes.filter((r) => r.method !== "ALL" && /^\/api\/(classes|assignments|students|try)\b/.test(r.path));
    const unlisted = mine
      .map((r) => `${r.method} ${r.path}`)
      .filter((key) => !known.has(key))
      // The board and a student's work are walked in board.test.ts. The student's round submit takes a student's token, not an instructor's, so it is not walked here: rounds.test.ts checks its 404s.
      .filter((key) => !/\/board$|\/students\/:studentId$/.test(key) && key !== "POST /api/assignments/:id/rounds");
    expect(unlisted).toEqual([]);
  });

  // POST /api/classes and POST /api/try take no id of anyone's: they act for the caller, so they are not walked here.
  for (const [method, route] of A6_ROUTES.filter(([, p]) => p.includes(":id"))) {
    it(`${method} ${route} answers 404 not_found for another instructor's id`, async () => {
      const path = pathFor(route);
      const res = await app.request(path, {
        method,
        headers: {
          authorization: "Bearer token-b",
          ...(bodyFor(method, path) ? { "content-type": "application/json" } : {}),
        },
        body: bodyFor(method, path),
      });
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("not_found");
    });
  }

  it("the stranger's class list does not show A's class", async () => {
    const res = await app.request("/api/classes", { headers: { authorization: "Bearer token-b" } });
    expect(res.status).toBe(200);
    expect((await res.json()).classes.map((c: { id: string }) => c.id)).not.toContain(classId);
  });

  it("nothing of A's was changed by the stranger's calls", async () => {
    const { rows } = await db.pool.query<{ name: string; title: string }>(
      "select (select name from app.classes where id = $1) as name, (select title from app.assignments where id = $2) as title",
      [classId, assignmentId],
    );
    expect(rows[0]).toEqual({ name: "A class", title: "Task" });
    const remaining = await db.pool.query<{ n: number }>("select count(*)::int as n from app.students where id = $1", [studentId]);
    expect(remaining.rows[0].n).toBe(1);
    expect(roundStudentId).not.toBe(studentId);
  });
});
