// @vitest-environment node
// The round calls, and every line of both tables in "One round, start to finish". The clock is the test's own.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { createDb } from "../../server/db";
import type { Deps, Engine } from "../../server/deps";
import { rowOf } from "../../server/rounds";
import { Refusal, type Program, type RoundResult } from "../../src/engine/contract";
import { makeRound as realRound } from "../../src/engine/core";
import { direct } from "../engine/direct";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";

const T0 = new Date("2026-12-28T12:00:00Z").getTime();
let clock = new Date(T0);
/** Seconds after T0. */
const at = (seconds: number) => { clock = new Date(T0 + seconds * 1000); };

const CODE = `function isPalindrome(text) {
  const clean = text.toLowerCase();
  let left = 0;
  let right = clean.length - 1;
  while (left < right) {
    if (clean[left] !== clean[right]) return false;
    left++;
    right--;
  }
  return true;
}`;
const CALLS = ['isPalindrome("Level")', 'isPalindrome("abca")', 'isPalindrome("ab")', 'isPalindrome("noon")'];

// What the engine does for the next call. Null runs the real engine.
let next: RoundResult | Error | null = null;
let gate: Promise<void> | null = null;
// Runs once, after the engine has its result and before it returns. Used to move the clock mid-run.
let during: (() => void) | null = null;
let engineCalls = 0;

const engine: Engine = {
  explore: async () => { throw new Error("unused"); },
  makeRound: async (program: Program, asked: string[]) => {
    engineCalls++;
    if (gate) await gate;
    const forced = next;
    next = null;
    if (forced instanceof Error) throw forced;
    const result = forced ?? (await realRound(direct, program, asked));
    const hook = during;
    during = null;
    hook?.();
    return result;
  },
  healthy: async () => true,
};

let db: TestDb;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await newTestDb();
  await createBrowserRoles(db.pool);
  await migrate(db.pool);
  const deps: Deps = {
    db: createDb(db.pool),
    auth: { instructor: async () => null },
    engine,
    now: () => clock,
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "k", languages: ["js"], trustProxy: false, version: "test" },
  };
  app = createApp(deps, { log: () => {} });
}, 120000);
afterAll(async () => { await db?.close(); });

beforeEach(() => { at(0); next = null; gate = null; during = null; engineCalls = 0; });

/** A class, an assignment with the palindrome calls, and a student who can call with `token`. */
async function setup(opts: { closesAt?: Date; archived?: boolean; calls?: string[] } = {}) {
  const pool = db.pool;
  const cls = await pool.query<{ id: string }>(
    "insert into app.classes (owner_id, name, join_code, archived_at) values (gen_random_uuid(), 'Class', $1, $2) returning id",
    [randomCode(), opts.archived ? clock : null],
  );
  const asg = await pool.query<{ id: string }>(
    "insert into app.assignments (class_id, title, lang, calls, closes_at) values ($1, 'Palindromes', 'js', $2, $3) returning id",
    [cls.rows[0].id, opts.calls ?? CALLS, opts.closesAt ?? null],
  );
  const token = randomUUID() + randomUUID();
  const stu = await pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Ann', 'ann', $2) returning id",
    [cls.rows[0].id, createHash("sha256").update(token).digest("hex")],
  );
  return { classId: cls.rows[0].id, assignmentId: asg.rows[0].id, studentId: stu.rows[0].id, token };
}

async function other(classId: string) {
  const token = randomUUID() + randomUUID();
  const stu = await db.pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Ben', 'ben', $2) returning id",
    [classId, createHash("sha256").update(token).digest("hex")],
  );
  return { studentId: stu.rows[0].id, token };
}

function randomCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
}

// `json` is the parsed reply. Each test checks its own shape, so it is `any` on purpose.
interface Res { status: number; text: string; json: any }
async function call(method: string, path: string, token: string | null, payload?: unknown): Promise<Res> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (payload !== undefined) headers["content-type"] = "application/json";
  const res = await app.request(path, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
  const text = await res.text();
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}

const submit = (token: string, assignmentId: string, code = CODE, requestId = randomUUID()) =>
  call("POST", `/api/assignments/${assignmentId}/rounds`, token, { requestId, code });
const view = (token: string, roundId: string) => call("GET", `/api/rounds/${roundId}`, token);
const open = (token: string, roundId: string, i: number) => call("POST", `/api/rounds/${roundId}/questions/${i}/open`, token);
const answer = (token: string, roundId: string, i: number, chosen: string[] | null) =>
  call("POST", `/api/rounds/${roundId}/questions/${i}/answer`, token, { chosen });

/** The right option ids of question i, read from the database. The student never sees these. */
async function rightOf(roundId: string, i: number): Promise<string[]> {
  const r = await db.pool.query<{ questions: { answer: string[] }[] }>("select questions from app.rounds where id = $1", [roundId]);
  return r.rows[0].questions[i].answer;
}
/** An option id that is not right for question i. */
async function wrongOf(roundId: string, i: number): Promise<string[]> {
  const r = await db.pool.query<{ questions: { answer: string[]; options: { id: string }[] }[] }>("select questions from app.rounds where id = $1", [roundId]);
  const q = r.rows[0].questions[i];
  return [q.options.find((o) => !q.answer.includes(o.id))!.id];
}

/** Opens and answers every question of a round in order, all right or all wrong. */
async function playAll(token: string, roundId: string, size: number, right: boolean) {
  for (let i = 0; i < size; i++) {
    expect((await open(token, roundId, i)).status).toBe(200);
    const chosen = right ? await rightOf(roundId, i) : await wrongOf(roundId, i);
    expect((await answer(token, roundId, i, chosen)).status).toBe(200);
  }
}

describe("POST /api/assignments/:id/rounds", () => {
  it("makes a round of 3 that is ready, with nothing shown yet (AC-3.1, AC-3.2)", async () => {
    const s = await setup();
    const res = await submit(s.token, s.assignmentId);
    expect(res.status).toBe(201);
    expect(res.json).toMatchObject({ kind: "round", round: { n: 1, size: 3, short: false, status: "ready", current: 0, asking: null, locked: [] } });
  });

  it("uses the same round for the same request id and makes no second one (AC-3.7)", async () => {
    const s = await setup();
    const id = randomUUID();
    const a = await submit(s.token, s.assignmentId, CODE, id);
    const b = await submit(s.token, s.assignmentId, CODE, id);
    expect(b.status).toBe(201);
    expect(b.json.round.id).toBe(a.json.round.id);
    expect(engineCalls).toBe(1);
  });

  it("makes a new round on a new submit and marks the open one left (AC-3.3)", async () => {
    const s = await setup();
    const first = (await submit(s.token, s.assignmentId)).json.round;
    const second = (await submit(s.token, s.assignmentId)).json.round;
    expect(second.n).toBe(2);
    expect((await view(s.token, first.id)).json.status).toBe("left");
  });

  it("answers round_running for another request while the first is still being made, and the same request waits for it", async () => {
    const s = await setup();
    let release!: () => void;
    gate = new Promise<void>((resolve) => { release = resolve; });
    const id = randomUUID();
    const first = submit(s.token, s.assignmentId, CODE, id);
    while (engineCalls < 1) await new Promise((r) => setTimeout(r, 5));
    const other = await submit(s.token, s.assignmentId);
    expect(other.status).toBe(409);
    expect(other.json.error.code).toBe("round_running");
    const same = submit(s.token, s.assignmentId, CODE, id);
    release();
    const [a, b] = await Promise.all([first, same]);
    expect(a.status).toBe(201);
    expect(b.json).toEqual(a.json);
    expect(engineCalls).toBe(1);
  });

  it("says too simple for a one-line function, and keeps the code (AC-3.11)", async () => {
    const s = await setup({ calls: ["unique([1, 1, 2])", "unique([])"] });
    const code = "const unique = (list) => [...new Set(list)];";
    const res = await submit(s.token, s.assignmentId, code);
    expect(res.status).toBe(201);
    expect(res.json).toEqual({
      kind: "none", reason: "too_simple",
      message: "Your code is handed in. It is too short to ask about, so your instructor will talk to you about it in person.",
    });
    const row = await db.pool.query<{ status: string; size: number; code: string }>("select status, size, code from app.rounds where student_id = $1", [s.studentId]);
    expect(row.rows).toEqual([{ status: "too_simple", size: 0, code }]);
  });

  it("gives a short round of 2 when only two new questions are possible (AC-3.10)", async () => {
    const s = await setup();
    const full = await realRound(direct, { lang: "js", code: CODE, calls: CALLS }, []);
    if (full.kind !== "full") throw new Error("expected a full round");
    next = { kind: "short", questions: [full.questions[0], full.questions[1]] };
    const made = (await submit(s.token, s.assignmentId)).json.round;
    expect(made).toMatchObject({ size: 2, short: true });
    await playAll(s.token, made.id, 2, true);
    expect((await view(s.token, made.id)).json.status).toBe("finished");
  });

  it("says used up with the finished-round message when a round was finished (AC-3.11, AC-3.12)", async () => {
    const s = await setup();
    const done = (await submit(s.token, s.assignmentId)).json.round;
    await playAll(s.token, done.id, 3, true);
    next = { kind: "none", reason: "used_up" };
    const res = await submit(s.token, s.assignmentId);
    expect(res.json).toEqual({ kind: "none", reason: "used_up", message: "There are no new questions left about this code. Your first finished round still counts." });
  });

  it("says used up and to ask the instructor when no round was finished", async () => {
    const s = await setup();
    await submit(s.token, s.assignmentId);
    next = { kind: "none", reason: "used_up" };
    const res = await submit(s.token, s.assignmentId);
    expect(res.json).toEqual({ kind: "none", reason: "used_up", message: "There are no new questions left about this code. Ask your instructor what to do next." });
  });

  it("gives code_unusable with the reason when the engine refuses the code, and stores nothing", async () => {
    const s = await setup();
    next = new Refusal("syntax", "The code has a syntax error on line 1.");
    const res = await submit(s.token, s.assignmentId, "function (");
    expect(res.status).toBe(422);
    expect(res.json.error).toEqual({ code: "code_unusable", message: "The code has a syntax error on line 1." });
    expect((await db.pool.query("select 1 from app.rounds where student_id = $1", [s.studentId])).rowCount).toBe(0);
  });

  it("refuses a new round after the assignment closes, without running the code (AC-1.6 style close)", async () => {
    const s = await setup({ closesAt: new Date(T0 - 1000) });
    const res = await submit(s.token, s.assignmentId);
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe("assignment_closed");
    expect(engineCalls).toBe(0);
  });

  it("refuses a round whose code finished after the assignment closed, and stores no row (closes_at during the run)", async () => {
    const s = await setup({ closesAt: new Date(T0 + 100 * 1000) });
    during = () => at(200);
    const res = await submit(s.token, s.assignmentId);
    expect(engineCalls).toBe(1);
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe("assignment_closed");
    expect((await db.pool.query("select 1 from app.rounds where student_id = $1", [s.studentId])).rowCount).toBe(0);
  });

  it("does not return another assignment's round for the same request id while the first is being made", async () => {
    const s = await setup();
    const second = await db.pool.query<{ id: string }>(
      "insert into app.assignments (class_id, title, lang, calls) select class_id, 'Second', 'js', calls from app.assignments where id = $1 returning id",
      [s.assignmentId],
    );
    let release!: () => void;
    gate = new Promise<void>((resolve) => { release = resolve; });
    const id = randomUUID();
    const first = submit(s.token, s.assignmentId, CODE, id);
    while (engineCalls < 1) await new Promise((r) => setTimeout(r, 5));
    const mixed = submit(s.token, second.rows[0].id, CODE, id);
    release();
    const [a, b] = await Promise.all([first, mixed]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(404);
    expect(b.json).toEqual({ error: { code: "not_found", message: "Not found." } });
    expect(engineCalls).toBe(1);
  });

  it("refuses a new round in an archived class with class_archived", async () => {
    const s = await setup({ archived: true });
    const res = await submit(s.token, s.assignmentId);
    expect(res.status).toBe(410);
    expect(res.json.error.code).toBe("class_archived");
  });

  it("never asks the same question twice for the same student and assignment (AC-3.3)", async () => {
    const s = await setup();
    const a = (await submit(s.token, s.assignmentId)).json.round;
    const askedA = (await db.pool.query<{ questions: { id: string }[] }>("select questions from app.rounds where id = $1", [a.id])).rows[0].questions.map((q) => q.id);
    const b = await submit(s.token, s.assignmentId);
    if (b.json.kind === "round") {
      const askedB = (await db.pool.query<{ questions: { id: string }[] }>("select questions from app.rounds where id = $1", [b.json.round.id])).rows[0].questions.map((q) => q.id);
      for (const id of askedB) expect(askedA).not.toContain(id);
    } else {
      expect(["too_simple", "used_up"]).toContain(b.json.reason);
    }
  });

  it("refuses bodies with extra fields, a missing request id, a code over 6000 characters or a request id that is not an id", async () => {
    const s = await setup();
    const path = `/api/assignments/${s.assignmentId}/rounds`;
    expect((await call("POST", path, s.token, { requestId: randomUUID(), code: CODE, extra: 1 })).json.error.code).toBe("bad_request");
    expect((await call("POST", path, s.token, { code: CODE })).json.error.code).toBe("bad_request");
    expect((await call("POST", path, s.token, { requestId: randomUUID(), code: "x".repeat(6001) })).json.error.code).toBe("bad_request");
    expect((await call("POST", path, s.token, { requestId: "nope", code: CODE })).json.error.code).toBe("bad_request");
  });

  it("refuses a request with no token, and an assignment of another class, with the same 404 as a missing one", async () => {
    const s = await setup();
    const none = await submit("", s.assignmentId);
    expect(none.status).toBe(401);
    expect(none.json.error.code).toBe("sign_in");
    const mine = await setup();
    expect((await submit(mine.token, mine.assignmentId)).status).toBe(201);
    const notMine = await submit(s.token, mine.assignmentId);
    const missing = await submit(s.token, randomUUID());
    expect(notMine.status).toBe(404);
    expect(missing.json).toEqual({ error: { code: "not_found", message: "Not found." } });
    expect(notMine.json).toEqual(missing.json);
  });
});

describe("the question calls, one round from start to finish", () => {
  it("opens question 0 once, then shows the same question with less time left (AC-3.2)", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    at(0);
    const first = await open(s.token, r.id, 0);
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ status: "asking", current: 0, asking: { secondsLeft: 90 }, locked: [] });
    at(30);
    const again = await open(s.token, r.id, 0);
    expect(again.json.asking.question.id).toBe(first.json.asking.question.id);
    expect(again.json.asking.secondsLeft).toBe(60);
  });

  it("reveals a right answer in time with its evidence and why (AC-3.1)", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    await open(s.token, r.id, 0);
    at(10);
    const res = await answer(s.token, r.id, 0, await rightOf(r.id, 0));
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ status: "revealed", current: 0, asking: null });
    expect(res.json.locked).toHaveLength(1);
    expect(res.json.locked[0]).toMatchObject({ index: 0, right: true, timedOut: false, seconds: 10 });
    expect(res.json.locked[0].evidence.length).toBeGreaterThan(0);
  });

  it("stores a wrong answer as wrong, and a second answer returns what was stored first (AC-3.8)", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    await open(s.token, r.id, 0);
    at(5);
    const first = await answer(s.token, r.id, 0, await wrongOf(r.id, 0));
    expect(first.json.locked[0].right).toBe(false);
    const second = await answer(s.token, r.id, 0, await rightOf(r.id, 0));
    expect(second.status).toBe(200);
    expect(second.json).toEqual(first.json);
  });

  it("refuses a question out of order with wrong_step, and opens the next one after the reveal", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    expect((await open(s.token, r.id, 1)).json.error.code).toBe("wrong_step");
    await open(s.token, r.id, 0);
    expect((await open(s.token, r.id, 1)).json.error.code).toBe("wrong_step");
    await answer(s.token, r.id, 0, await rightOf(r.id, 0));
    expect((await open(s.token, r.id, 2)).json.error.code).toBe("wrong_step");
    const next = await open(s.token, r.id, 1);
    expect(next.status).toBe(200);
    expect(next.json).toMatchObject({ status: "asking", current: 1 });
  });

  it("gives the same wrong_step for a later question whatever option id is sent, and opens nothing", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    const bogus = await answer(s.token, r.id, 1, ["not-an-option"]);
    const real = await answer(s.token, r.id, 1, await rightOf(r.id, 1));
    const none = await answer(s.token, r.id, 1, null);
    for (const res of [bogus, real, none]) {
      expect(res.status).toBe(409);
      expect(res.json.error.code).toBe("wrong_step");
    }
    expect(real.text).toBe(bogus.text);
    expect(none.text).toBe(bogus.text);
    expect((await view(s.token, r.id)).json).toMatchObject({ status: "ready", current: 0, locked: [] });
  });

  it("gives the same wrong_step for the question after the open one, with a bogus or a real option id", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    await open(s.token, r.id, 0);
    const bogus = await answer(s.token, r.id, 2, ["not-an-option"]);
    const real = await answer(s.token, r.id, 2, await rightOf(r.id, 2));
    expect(bogus.status).toBe(409);
    expect(real.text).toBe(bogus.text);
  });

  it("counts a late answer as out of time, whatever the browser says (AC-3.2)", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    at(0);
    await open(s.token, r.id, 0);
    at(94);
    const res = await answer(s.token, r.id, 0, await rightOf(r.id, 0));
    expect(res.json.locked[0]).toMatchObject({ timedOut: true, right: false, seconds: 90, chosen: [] });
  });

  it("counts an answer at 92 seconds, which is inside the network allowance", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    at(0);
    await open(s.token, r.id, 0);
    at(92);
    const res = await answer(s.token, r.id, 0, await rightOf(r.id, 0));
    expect(res.json.locked[0]).toMatchObject({ timedOut: false, right: true, seconds: 90 });
  });

  it("stores a null answer from the browser as out of time", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    await open(s.token, r.id, 0);
    at(5);
    const res = await answer(s.token, r.id, 0, null);
    expect(res.json.locked[0]).toMatchObject({ timedOut: true, right: false, chosen: [] });
  });

  it("shows a question that ran out while the page was gone as out of time when the round is read again (AC-3.7)", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    at(0);
    await open(s.token, r.id, 0);
    at(100);
    const res = await view(s.token, r.id);
    expect(res.json).toMatchObject({ status: "revealed", current: 0 });
    expect(res.json.locked[0]).toMatchObject({ timedOut: true, seconds: 90 });
  });

  it("finishes the round after the last answer, with the right count kept", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    await playAll(s.token, r.id, 3, true);
    expect((await view(s.token, r.id)).json).toMatchObject({ status: "finished", current: 2 });
    const row = await db.pool.query<{ right_count: number; finished_at: Date | null }>("select right_count, finished_at from app.rounds where id = $1", [r.id]);
    expect(row.rows[0].right_count).toBe(3);
    expect(row.rows[0].finished_at).not.toBeNull();
  });

  it("answers two answers at the same moment with one stored answer (AC-3.8)", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    await open(s.token, r.id, 0);
    at(3);
    const [a, b] = await Promise.all([
      answer(s.token, r.id, 0, await rightOf(r.id, 0)),
      answer(s.token, r.id, 0, await wrongOf(r.id, 0)),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(a.json).toEqual(b.json);
    const count = await db.pool.query("select 1 from app.answers a join app.rounds r on r.id = a.round_id where r.id = $1 and a.idx = 0", [r.id]);
    expect(count.rowCount).toBe(1);
  });

  it("refuses an answer that is not one of the question's options, with bad_request", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    await open(s.token, r.id, 0);
    expect((await answer(s.token, r.id, 0, ["not-an-option"])).json.error.code).toBe("bad_request");
    expect((await answer(s.token, r.id, 0, [])).json.error.code).toBe("bad_request");
  });

  it("keeps a round that was made before the assignment closed, and finishes it (AC-3.1)", async () => {
    const s = await setup({ closesAt: new Date(T0 + 500 * 1000) });
    const r = (await submit(s.token, s.assignmentId)).json.round;
    at(600);
    expect((await open(s.token, r.id, 0)).status).toBe(200);
    expect((await submit(s.token, s.assignmentId)).json.error.code).toBe("assignment_closed");
  });
});

describe("the board reads a student's rounds (rowOf)", () => {
  it("lets the first finished round decide and closes a question that ran out (AC-3.4, AC-3.8)", async () => {
    const s = await setup();
    const first = (await submit(s.token, s.assignmentId)).json.round;
    await playAll(s.token, first.id, 3, false);
    const second = (await submit(s.token, s.assignmentId)).json.round;
    await playAll(s.token, second.id, 3, true);
    const row = await rowOf(createDb(db.pool), clock, s.assignmentId, s.studentId);
    expect(row).toMatchObject({ verdict: "failed", first: { n: 1, size: 3, right: 0 }, latest: { n: 2, size: 3, right: 3 }, left: 0 });

    const ran = (await submit(s.token, s.assignmentId)).json.round;
    await open(s.token, ran.id, 0);
    at(200);
    await rowOf(createDb(db.pool), clock, s.assignmentId, s.studentId);
    const after = await db.pool.query<{ status: string }>("select status from app.rounds where id = $1", [ran.id]);
    expect(after.rows[0].status).toBe("revealed");
  });
});

describe("failures a student can meet", () => {
  it("refuses an index that is not a whole number written as digits, with wrong_step", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    for (const index of ["0.0", "1e0", "-0", " 0", "0x0"]) {
      const opened = await call("POST", `/api/rounds/${r.id}/questions/${index}/open`, s.token);
      expect(opened.status).toBe(409);
      expect(opened.json.error.code).toBe("wrong_step");
      const answered = await call("POST", `/api/rounds/${r.id}/questions/${index}/answer`, s.token, { chosen: null });
      expect(answered.status).toBe(409);
      expect(answered.json.error.code).toBe("wrong_step");
    }
    expect((await view(s.token, r.id)).json).toMatchObject({ status: "ready", current: 0 });
  });

  it("refuses a wrong step with 409 and an unknown round with the same 404 as another student's", async () => {
    const s = await setup();
    const r = (await submit(s.token, s.assignmentId)).json.round;
    const b = await other((await db.pool.query<{ class_id: string }>("select class_id from app.students where id = $1", [s.studentId])).rows[0].class_id);
    const mine = await view(b.token, r.id);
    const missing = await view(b.token, randomUUID());
    expect(mine.status).toBe(404);
    expect(mine.json).toEqual(missing.json);
    expect((await view(s.token, "not-a-uuid")).json.error.code).toBe("not_found");
    expect((await view("", r.id)).json.error.code).toBe("sign_in");
  });
});
