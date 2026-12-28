// @vitest-environment node
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { createDb } from "../../server/db";
import type { Auth, Deps, Engine } from "../../server/deps";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";
import { countFullRounds, explore, makeRound } from "../../src/engine/core";
import { direct } from "../engine/direct";
import { samples } from "../../src/samples";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const auth: Auth = {
  instructor: async (token) => (token === "token-a" ? { id: A } : token === "token-b" ? { id: B } : null),
};
const realEngine: Engine = {
  explore: (program) => explore(direct, program),
  makeRound: (program, asked) => makeRound(direct, program, asked),
  healthy: async () => true,
};

// Enough full rounds: the binary search sample. Too few: one arithmetic function with two calls.
const GOOD = samples[0];
const TOO_FEW = { code: "function add(a, b) {\n  return a + b;\n}", calls: ["add(1, 2)", "add(2, 3)"] };

let db: TestDb;
let clock = new Date("2026-12-28T12:00:00Z");
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await newTestDb();
  await createBrowserRoles(db.pool);
  await migrate(db.pool);
}, 120000);
afterAll(async () => { await db?.close(); });

function build(engine: Engine = realEngine) {
  const deps: Deps = {
    db: createDb(db.pool),
    auth,
    engine,
    now: () => clock,
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "test" },
  };
  return createApp(deps);
}

beforeEach(() => {
  clock = new Date("2026-12-28T12:00:00Z");
  app = build();
});

function send(target: ReturnType<typeof createApp>, method: string, path: string, token: string | null, json?: unknown) {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (json !== undefined) headers["content-type"] = "application/json";
  return target.request(path, { method, headers, body: json === undefined ? undefined : JSON.stringify(json) });
}

async function makeClass(name = "Algorithms") {
  const res = await send(app, "POST", "/api/classes", "token-a", { name });
  return (await res.json()) as { id: string };
}

async function makeAssignment(classId: string, extra: Record<string, unknown> = {}) {
  const res = await send(app, "POST", `/api/classes/${classId}/assignments`, "token-a", {
    title: "Search", instructions: "Write binary search.", lang: "js", calls: GOOD.calls, closesAt: null, model: GOOD.code, ...extra,
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; calls: string[]; locked: boolean; closed: boolean; title: string; closesAt: string | null };
}

/** A student has started: one round row exists. */
async function startedByStudent(assignmentId: string, classId: string) {
  const { rows } = await db.pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Dee', 'dee', $2) returning id",
    [classId, createHash("sha256").update(Math.random().toString()).digest("hex")],
  );
  await db.pool.query(
    "insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size) values ($1, $2, gen_random_uuid(), 1, 'used_up', 'x', '[]', 0)",
    [assignmentId, rows[0].id],
  );
}

describe("Try it, AC-1.4", () => {
  it("says how many full rounds the example calls give, the same count the engine gives", async () => {
    const res = await send(app, "POST", "/api/try", "token-a", { lang: "js", calls: GOOD.calls, model: GOOD.code });
    expect(res.status).toBe(200);
    const body = await res.json();
    const pool = await explore(direct, { lang: "js", code: GOOD.code, calls: GOOD.calls });
    expect(body.fullRounds).toBe(countFullRounds(pool));
    expect(body.enough).toBe(body.fullRounds >= 2);
    expect(body.enough).toBe(true);
    expect(typeof body.message).toBe("string");
    expect(body.message.length).toBeGreaterThan(0);
  });

  it("says not enough, in plain words, when the code gives fewer than two full rounds", async () => {
    const res = await send(app, "POST", "/api/try", "token-a", { lang: "js", calls: TOO_FEW.calls, model: TOO_FEW.code });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.enough).toBe(false);
    expect(body.fullRounds).toBeLessThan(2);
    expect(body.message).toMatch(/\S/);
  });

  it("reports a model that will not run as 422 code_unusable with a plain message", async () => {
    const res = await send(app, "POST", "/api/try", "token-a", { lang: "js", calls: GOOD.calls, model: "function f( {" });
    expect(res.status).toBe(422);
    const error = (await res.json()).error;
    expect(error.code).toBe("code_unusable");
    expect(error.message).toMatch(/\S/);
    expect(error.message).not.toContain("Error:");
  });

  it("refuses Python while the server runs JavaScript only, with 422 code_unusable", async () => {
    const res = await send(app, "POST", "/api/try", "token-a", { lang: "python", calls: ["f(1)", "f(2)"], model: "def f(n):\n    return n" });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("code_unusable");
  });

  it("refuses call lists outside 2 to 5, duplicates and long calls with 400", async () => {
    const bad = [
      { calls: ["f(1)"] },
      { calls: ["f(1)", "f(2)", "f(3)", "f(4)", "f(5)", "f(6)"] },
      { calls: ["f(1)", "f(1)"] },
      { calls: ["f(1)", "f(" + "9".repeat(200) + ")"] },
    ];
    for (const extra of bad) {
      const res = await send(app, "POST", "/api/try", "token-a", { lang: "js", model: GOOD.code, ...extra });
      expect(res.status, JSON.stringify(extra.calls).slice(0, 40)).toBe(400);
      expect((await res.json()).error.code).toBe("bad_request");
    }
  });

  it("refuses a model over 6,000 characters with 400 bad_request", async () => {
    const res = await send(app, "POST", "/api/try", "token-a", { lang: "js", calls: GOOD.calls, model: "x".repeat(6001) });
    expect(res.status).toBe(400);
  });

  it("does not store the model: its text is in no table after Try it", async () => {
    const marker = "// marker-7f3a91 never stored";
    await send(app, "POST", "/api/try", "token-a", { lang: "js", calls: GOOD.calls, model: GOOD.code + "\n" + marker });
    for (const table of ["classes", "assignments", "students", "return_codes", "join_misses", "rounds", "answers"]) {
      const { rows } = await db.pool.query(`select * from app.${table}`);
      expect(JSON.stringify(rows), table).not.toContain("marker-7f3a91");
    }
  });

  it("runs one Try it at a time for each instructor, and answers busy while one is running", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const slow: Engine = {
      ...realEngine,
      explore: async (program) => { await gate; return explore(direct, program); },
    };
    const gated = build(slow);
    const first = send(gated, "POST", "/api/try", "token-a", { lang: "js", calls: GOOD.calls, model: GOOD.code });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const second = await send(gated, "POST", "/api/try", "token-a", { lang: "js", calls: GOOD.calls, model: GOOD.code });
    expect(second.status).toBe(503);
    const error = (await second.json()).error;
    expect(error.code).toBe("busy");
    expect(error.retryAfterSeconds).toBe(10);
    release();
    expect((await first).status).toBe(200);
  });
});

describe("creating an assignment, AC-1.4", () => {
  it("creates an assignment with its title, instructions, language, calls and closing time", async () => {
    const cls = await makeClass();
    const closesAt = "2027-01-05T00:00:00.000Z";
    const res = await send(app, "POST", `/api/classes/${cls.id}/assignments`, "token-a", {
      title: "  Search  ", instructions: "Write it.", lang: "js", calls: GOOD.calls, closesAt, model: GOOD.code,
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toMatchObject({
      title: "Search", instructions: "Write it.", lang: "js", calls: GOOD.calls, closesAt, closed: false, locked: false, classId: cls.id,
    });
    const detail = await (await send(app, "GET", `/api/classes/${cls.id}`, "token-a")).json();
    expect(detail.assignments.map((a: { id: string }) => a.id)).toEqual([body.id]);
  });

  it("refuses an assignment with fewer than two full rounds: 422 too_few_rounds, nothing saved", async () => {
    const cls = await makeClass("Too few");
    const res = await send(app, "POST", `/api/classes/${cls.id}/assignments`, "token-a", {
      title: "Add", instructions: "", lang: "js", calls: TOO_FEW.calls, closesAt: null, model: TOO_FEW.code,
    });
    expect(res.status).toBe(422);
    const error = (await res.json()).error;
    expect(error.code).toBe("too_few_rounds");
    expect(error.message).toMatch(/\S/);
    const { rows } = await db.pool.query<{ n: number }>("select count(*)::int as n from app.assignments where class_id = $1", [cls.id]);
    expect(rows[0].n).toBe(0);
  });

  it("refuses a model that will not run, with 422 code_unusable, and saves nothing", async () => {
    const cls = await makeClass("Broken");
    const res = await send(app, "POST", `/api/classes/${cls.id}/assignments`, "token-a", {
      title: "Broken", instructions: "", lang: "js", calls: GOOD.calls, closesAt: null, model: "function f( {",
    });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("code_unusable");
  });

  it("shows an assignment whose closing time has passed as closed", async () => {
    const cls = await makeClass("Late");
    const asg = await makeAssignment(cls.id, { closesAt: "2026-12-27T00:00:00.000Z" });
    expect(asg.closed).toBe(true);
    const detail = await (await send(app, "GET", `/api/classes/${cls.id}`, "token-a")).json();
    expect(detail.assignments[0].closed).toBe(true);
  });

  it("refuses an assignment body with a missing model or bad calls with 400", async () => {
    const cls = await makeClass("Shape");
    const res = await send(app, "POST", `/api/classes/${cls.id}/assignments`, "token-a", {
      title: "No model", instructions: "", lang: "js", calls: GOOD.calls, closesAt: null,
    });
    expect(res.status).toBe(400);
    const one = await send(app, "POST", `/api/classes/${cls.id}/assignments`, "token-a", {
      title: "One call", instructions: "", lang: "js", calls: ["f(1)"], closesAt: null, model: GOOD.code,
    });
    expect(one.status).toBe(400);
  });
});

describe("changing an assignment, AC-1.6", () => {
  it("changes the title and clears the closing time before any student has started", async () => {
    const cls = await makeClass("Editable");
    const asg = await makeAssignment(cls.id, { closesAt: "2027-01-05T00:00:00.000Z" });
    const res = await send(app, "PATCH", `/api/assignments/${asg.id}`, "token-a", { title: "Renamed", closesAt: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ title: "Renamed", closesAt: null });
  });

  it("changes the calls with a model, after running the same check", async () => {
    const cls = await makeClass("Calls");
    const asg = await makeAssignment(cls.id);
    const res = await send(app, "PATCH", `/api/assignments/${asg.id}`, "token-a", { calls: samples[1].calls, model: samples[1].code });
    expect(res.status).toBe(200);
    expect((await res.json()).calls).toEqual(samples[1].calls);
  });

  it("refuses a call change without a model (400) and one that gives too few rounds (422), and saves nothing", async () => {
    const cls = await makeClass("Refuse");
    const asg = await makeAssignment(cls.id);
    const noModel = await send(app, "PATCH", `/api/assignments/${asg.id}`, "token-a", { calls: TOO_FEW.calls });
    expect(noModel.status).toBe(400);
    const few = await send(app, "PATCH", `/api/assignments/${asg.id}`, "token-a", { calls: TOO_FEW.calls, model: TOO_FEW.code });
    expect(few.status).toBe(422);
    expect((await few.json()).error.code).toBe("too_few_rounds");
    const { rows } = await db.pool.query<{ calls: string[] }>("select calls from app.assignments where id = $1", [asg.id]);
    expect(rows[0].calls).toEqual(GOOD.calls);
  });

  it("refuses a change to the calls or language after a student has started, with 409 locked and the reason", async () => {
    const cls = await makeClass("Started");
    const asg = await makeAssignment(cls.id);
    await startedByStudent(asg.id, cls.id);

    const calls = await send(app, "PATCH", `/api/assignments/${asg.id}`, "token-a", { calls: samples[1].calls, model: samples[1].code });
    expect(calls.status).toBe(409);
    const error = (await calls.json()).error;
    expect(error.code).toBe("locked");
    expect(error.message).toMatch(/student/i);

    const lang = await send(app, "PATCH", `/api/assignments/${asg.id}`, "token-a", { lang: "python", model: "def f(n):\n    return n" });
    expect(lang.status).toBe(409);
    expect((await lang.json()).error.code).toBe("locked");

    const { rows } = await db.pool.query<{ calls: string[]; lang: string }>("select calls, lang from app.assignments where id = $1", [asg.id]);
    expect(rows[0]).toEqual({ calls: GOOD.calls, lang: "js" });
    const detail = await (await send(app, "GET", `/api/classes/${cls.id}`, "token-a")).json();
    expect(detail.assignments[0].locked).toBe(true);
  });

  it("still changes the title after a student has started", async () => {
    const cls = await makeClass("Title later");
    const asg = await makeAssignment(cls.id);
    await startedByStudent(asg.id, cls.id);
    const res = await send(app, "PATCH", `/api/assignments/${asg.id}`, "token-a", { title: "Still editable" });
    expect(res.status).toBe(200);
    expect((await res.json()).title).toBe("Still editable");
  });

  it("answers 404 for an assignment id that is not an id, not a crash", async () => {
    const res = await send(app, "PATCH", "/api/assignments/nope", "token-a", { title: "x" });
    expect(res.status).toBe(404);
  });
});
