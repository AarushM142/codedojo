// @vitest-environment node
// The board and one student's work (ARCHITECTURE.md, "Verdicts in a class" and "Where each screen gets its data").
// AC-4.1 (every student, worst first), AC-4.2 (a finished round shows), AC-4.3 (one student's work), AC-4.5 (200 students in under 500 ms), AC-1.5 (another instructor gets not_found).
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { createDb } from "../../server/db";
import type { Auth, Db, Deps, Engine } from "../../server/deps";
import { rowOf } from "../../server/rounds";
import { randomCode } from "../../server/routes/classes";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";
import { explore, makeRound as realRound } from "../../src/engine/core";
import type { Program } from "../../src/engine/contract";
import type { Board, StudentWork } from "../../src/class/api";
import type { Question } from "../../src/types";
import { direct } from "../engine/direct";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const MISSING = "99999999-9999-4999-8999-999999999999";
const T0 = new Date("2026-12-28T12:00:00Z");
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

const auth: Auth = {
  instructor: async (token) => (token === "token-a" ? { id: A } : token === "token-b" ? { id: B } : null),
};
const engine: Engine = {
  explore: (program) => explore(direct, program),
  makeRound: (program, asked) => realRound(direct, program, asked),
  healthy: async () => true,
};

let db: TestDb;
let app: ReturnType<typeof createApp>;
let clock = T0;
/** Three real questions, made once, so seeded rounds have the shape the server stores. */
let sample: Question[] = [];

beforeAll(async () => {
  db = await newTestDb();
  await createBrowserRoles(db.pool);
  await migrate(db.pool);
  const program: Program = { lang: "js", code: CODE, calls: CALLS };
  const made = await realRound(direct, program, []);
  if (made.kind !== "full") throw new Error("the palindrome code should give three questions");
  sample = [...made.questions];
  const deps: Deps = {
    db: createDb(db.pool),
    auth,
    engine,
    now: () => clock,
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "test" },
  };
  app = createApp(deps, { log: () => {} });
}, 120000);
afterAll(async () => { await db?.close(); });

beforeEach(() => { clock = T0; });

const seconds = (s: number) => new Date(T0.getTime() + s * 1000);

/** A class owned by `owner` with one assignment. */
async function assignmentFor(owner: string, className = "A class", closesAt: Date | null = null) {
  const cls = await db.pool.query<{ id: string }>(
    "insert into app.classes (owner_id, name, join_code) values ($1, $2, $3) returning id",
    [owner, className, randomCode(6)],
  );
  const asg = await db.pool.query<{ id: string }>(
    "insert into app.assignments (class_id, title, lang, calls, closes_at) values ($1, 'Task', 'js', $2, $3) returning id",
    [cls.rows[0].id, CALLS, closesAt],
  );
  return { classId: cls.rows[0].id, assignmentId: asg.rows[0].id };
}

async function student(classId: string, name: string): Promise<{ id: string; token: string }> {
  const token = randomUUID() + randomUUID();
  const stu = await db.pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, $2, $3, $4) returning id",
    [classId, name, name.toLowerCase(), createHash("sha256").update(token).digest("hex")],
  );
  return { id: stu.rows[0].id, token };
}

interface Seed { n: number; status: string; size: 0 | 2 | 3; right?: number; openedAt?: Date }

/** A stored round in the shape the server writes. Returns its id. */
async function seedRound(assignmentId: string, studentId: string, s: Seed): Promise<string> {
  const questions = sample.slice(0, s.size);
  const finishedAt = s.status === "finished" ? clock : null;
  const row = await db.pool.query<{ id: string }>(
    `insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size, current, opened_at, right_count, created_at, finished_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, $11, $12) returning id`,
    [assignmentId, studentId, randomUUID(), s.n, s.status, CODE, JSON.stringify(questions), s.size, s.openedAt ?? null, s.right ?? 0, clock, finishedAt],
  );
  return row.rows[0].id;
}

function get(path: string, token: string | null) {
  return app.request(path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
}

/** The verdict class from the board's rules: one student for each verdict, and the edge cases. */
async function verdictClass() {
  const { classId, assignmentId } = await assignmentFor(A);
  const seeds: [string, Seed[]][] = [
    ["Ann", [{ n: 1, status: "finished", size: 3, right: 1 }]],
    ["Ivy", [{ n: 1, status: "finished", size: 3, right: 0 }]],
    ["Lee", [{ n: 1, status: "left", size: 3 }, { n: 2, status: "finished", size: 3, right: 1 }]],
    ["Dee", [{ n: 1, status: "too_simple", size: 0 }]],
    ["Bea", [{ n: 1, status: "finished", size: 3, right: 2 }]],
    ["Hal", [{ n: 1, status: "finished", size: 2, right: 1 }]],
    ["Fay", [{ n: 1, status: "revealed", size: 3 }]],
    ["Jon", [{ n: 1, status: "used_up", size: 0 }]],
    ["Max", [{ n: 1, status: "asking", size: 3, openedAt: seconds(-200) }]],
    ["Eli", []],
    ["Cy", [{ n: 1, status: "finished", size: 3, right: 3 }]],
    ["Gus", [{ n: 1, status: "finished", size: 2, right: 2 }]],
    ["Kim", [{ n: 1, status: "finished", size: 3, right: 3 }, { n: 2, status: "finished", size: 3, right: 0 }]],
  ];
  const ids: Record<string, string> = {};
  // Inserted in reverse, so the rows come back out of worst-first order and the board's sort is what puts them right.
  for (const [name, rounds] of [...seeds].reverse()) {
    const s = await student(classId, name);
    ids[name] = s.id;
    for (const r of rounds) await seedRound(assignmentId, s.id, r);
  }
  return { classId, assignmentId, ids };
}

describe("the board, AC-4.1", () => {
  it("lists every student, worst first, with the verdict, label, action and order", async () => {
    const { assignmentId } = await verdictClass();
    const res = await get(`/api/assignments/${assignmentId}/board`, "token-a");
    expect(res.status).toBe(200);
    const board = (await res.json()) as Board;
    expect(board.rows.map((r) => r.name)).toEqual(["Ann", "Ivy", "Lee", "Dee", "Bea", "Hal", "Fay", "Jon", "Max", "Eli", "Cy", "Gus", "Kim"]);
    const FAILED = ["failed", "Failed defence", "Hold a viva", 1];
    const NOT_QUESTIONABLE = ["not_questionable", "Could not be questioned, ask in person", "Ask in person", 2];
    const PARTLY = ["partly", "Partly defended", "Ask about the missed question", 3];
    const NOT_FINISHED = ["not_finished", "Not finished", "Ask them to finish", 4];
    const NOT_STARTED = ["not_started", "Not started", "Wait", 5];
    const DEFENDED = ["defended", "Defended", "No action", 6];
    const WANT: Record<string, unknown[]> = {
      Ann: FAILED, Ivy: FAILED, Lee: FAILED,
      Dee: NOT_QUESTIONABLE,
      Bea: PARTLY, Hal: PARTLY,
      Fay: NOT_FINISHED, Max: NOT_FINISHED,
      Jon: ["not_finished", "Not finished", "Ask in person", 4],
      Eli: NOT_STARTED,
      Cy: DEFENDED, Gus: DEFENDED, Kim: DEFENDED,
    };
    for (const row of board.rows) {
      expect([row.verdict, row.label, row.action, row.order], row.name).toEqual(WANT[row.name]);
    }
  });

  it("gives the first finished round, the latest one, and what was left early", async () => {
    const { assignmentId } = await verdictClass();
    const board = (await (await get(`/api/assignments/${assignmentId}/board`, "token-a")).json()) as Board;
    const by = Object.fromEntries(board.rows.map((r) => [r.name, r]));
    expect(by.Kim.first).toEqual({ n: 1, size: 3, right: 3 });
    expect(by.Kim.latest).toEqual({ n: 2, size: 3, right: 0 });
    expect(by.Ann.first).toEqual({ n: 1, size: 3, right: 1 });
    expect(by.Ann.latest).toBeNull();
    expect(by.Lee.first).toEqual({ n: 2, size: 3, right: 1 });
    expect(by.Lee.left).toBe(1);
    expect(by.Hal.first).toEqual({ n: 1, size: 2, right: 1 });
    expect(by.Gus.first).toEqual({ n: 1, size: 2, right: 2 });
    expect(by.Eli.first).toBeNull();
    expect(by.Eli.left).toBe(0);
  });

  it("says a round is open now, and that the latest code has no new questions", async () => {
    const { assignmentId } = await verdictClass();
    const board = (await (await get(`/api/assignments/${assignmentId}/board`, "token-a")).json()) as Board;
    const by = Object.fromEntries(board.rows.map((r) => [r.name, r]));
    expect(by.Fay.openNow).toBe(true);
    expect(by.Fay.usedUp).toBe(false);
    expect(by.Jon.usedUp).toBe(true);
    expect(by.Jon.openNow).toBe(false);
    expect(by.Kim.openNow).toBe(false);
  });

  it("reading the board closes a question whose time ran out, and keeps the verdict open", async () => {
    const { assignmentId, ids } = await verdictClass();
    const before = await db.pool.query<{ status: string }>(
      "select status from app.rounds where assignment_id = $1 and student_id = $2", [assignmentId, ids.Max],
    );
    expect(before.rows[0].status).toBe("asking");
    const res = await get(`/api/assignments/${assignmentId}/board`, "token-a");
    expect(res.status).toBe(200);
    const board = (await res.json()) as Board;
    const max = board.rows.find((r) => r.name === "Max")!;
    expect(max.verdict).toBe("not_finished");
    expect(max.openNow).toBe(true);
    const after = await db.pool.query<{ status: string; timed_out: boolean; is_right: boolean }>(
      `select r.status, a.timed_out, a.is_right from app.rounds r join app.answers a on a.round_id = r.id
        where r.assignment_id = $1 and r.student_id = $2`,
      [assignmentId, ids.Max],
    );
    expect(after.rows).toEqual([{ status: "revealed", timed_out: true, is_right: false }]);
  });

  it("says the class name, the time it was made, and the assignment as the API shows it", async () => {
    const { assignmentId } = await verdictClass();
    const board = (await (await get(`/api/assignments/${assignmentId}/board`, "token-a")).json()) as Board;
    expect(board.className).toBe("A class");
    expect(board.at).toBe(T0.toISOString());
    expect(board.assignment.id).toBe(assignmentId);
    expect(board.assignment.locked).toBe(true);
    expect(board.assignment.closed).toBe(false);
  });

  it("an empty class gives no rows and is not an error", async () => {
    const { assignmentId } = await assignmentFor(A, "Empty");
    const res = await get(`/api/assignments/${assignmentId}/board`, "token-a");
    expect(res.status).toBe(200);
    expect(((await res.json()) as Board).rows).toEqual([]);
  });

  it("opens within 500 ms with 200 students, AC-4.5", async () => {
    const { classId, assignmentId } = await assignmentFor(A, "Big");
    for (let i = 0; i < 200; i++) {
      const s = await student(classId, `Student ${String(i).padStart(3, "0")}`);
      await seedRound(assignmentId, s.id, { n: 1, status: "finished", size: 3, right: i % 4 });
    }
    const started = performance.now();
    const res = await get(`/api/assignments/${assignmentId}/board`, "token-a");
    const elapsed = performance.now() - started;
    expect(res.status).toBe(200);
    expect(((await res.json()) as Board).rows).toHaveLength(200);
    expect(elapsed, `took ${Math.round(elapsed)} ms`).toBeLessThan(500);
  }, 120000);
});

describe("another instructor and strangers, AC-1.5", () => {
  it("the owner gets the board, and another instructor gets the same 404 as an id that does not exist", async () => {
    const { assignmentId } = await verdictClass();
    const owner = await get(`/api/assignments/${assignmentId}/board`, "token-a");
    expect(owner.status).toBe(200);
    const stranger = await get(`/api/assignments/${assignmentId}/board`, "token-b");
    expect(stranger.status).toBe(404);
    const strangerBody = await stranger.json();
    expect(strangerBody.error.code).toBe("not_found");
    const missing = await get(`/api/assignments/${MISSING}/board`, "token-b");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual(strangerBody);
  });

  it("another instructor gets 404 for one student's work, the same as a missing student", async () => {
    const { assignmentId, ids } = await verdictClass();
    const owner = await get(`/api/assignments/${assignmentId}/students/${ids.Kim}`, "token-a");
    expect(owner.status).toBe(200);
    const stranger = await get(`/api/assignments/${assignmentId}/students/${ids.Kim}`, "token-b");
    expect(stranger.status).toBe(404);
    const missing = await get(`/api/assignments/${assignmentId}/students/${MISSING}`, "token-b");
    expect(await missing.json()).toEqual(await stranger.json());
  });

  it("a student from another class is not found in this assignment, AC-4.3", async () => {
    const { assignmentId, ids } = await verdictClass();
    const insider = await get(`/api/assignments/${assignmentId}/students/${ids.Kim}`, "token-a");
    expect(insider.status).toBe(200);
    const other = await assignmentFor(A, "Other class");
    const outsider = await student(other.classId, "Zed");
    const res = await get(`/api/assignments/${assignmentId}/students/${outsider.id}`, "token-a");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  it("no token gets 401 sign_in", async () => {
    const { assignmentId } = await verdictClass();
    const owner = await get(`/api/assignments/${assignmentId}/board`, "token-a");
    expect(owner.status).toBe(200);
    const res = await get(`/api/assignments/${assignmentId}/board`, null);
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("sign_in");
  });

  it("an id that is not an id is not found", async () => {
    const { assignmentId } = await verdictClass();
    const owner = await get(`/api/assignments/${assignmentId}/board`, "token-a");
    expect(owner.status).toBe(200);
    const res = await get("/api/assignments/not-an-id/board", "token-a");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });
});

describe("one student's work, AC-4.3", () => {
  it("gives the student, the assignment, the same row as the board, and every round with its answers", async () => {
    const { assignmentId, ids } = await verdictClass();
    // Two answers for Kim's first round: one right, one out of time.
    const first = await db.pool.query<{ id: string }>(
      "select id from app.rounds where assignment_id = $1 and student_id = $2 and n = 1", [assignmentId, ids.Kim],
    );
    for (const idx of [0, 1, 2]) {
      await db.pool.query(
        "insert into app.answers (round_id, idx, chosen, is_right, seconds, timed_out, at) values ($1, $2, $3, true, 12, false, $4)",
        [first.rows[0].id, idx, [sample[idx].options[0].id], clock],
      );
    }
    const board = (await (await get(`/api/assignments/${assignmentId}/board`, "token-a")).json()) as Board;
    const res = await get(`/api/assignments/${assignmentId}/students/${ids.Kim}`, "token-a");
    expect(res.status).toBe(200);
    const work = (await res.json()) as StudentWork;
    expect(work.student).toEqual({ id: ids.Kim, name: "Kim" });
    expect(work.assignment.id).toBe(assignmentId);
    expect(work.row).toEqual(board.rows.find((r) => r.name === "Kim"));
    expect(work.rounds.map((r) => r.n)).toEqual([1, 2]);
    expect(work.rounds[0]).toMatchObject({ status: "finished", size: 3, right: 3, code: CODE, at: T0.toISOString() });
    expect(work.rounds[0].answers).toHaveLength(3);
    expect(work.rounds[0].answers[1]).toMatchObject({ index: 1, right: true, timedOut: false, seconds: 12, chosen: [sample[1].options[0].id] });
    expect(work.rounds[0].answers[1].question.prompt).toBe(sample[1].prompt);
    expect(work.rounds[0].answers[1].answer).toEqual(sample[1].answer);
    expect(work.rounds[1]).toMatchObject({ status: "finished", size: 3, right: 0, answers: [] });
  });

  it("shows each round's state with the names the board uses", async () => {
    const { assignmentId, ids } = await verdictClass();
    const lee = (await (await get(`/api/assignments/${assignmentId}/students/${ids.Lee}`, "token-a")).json()) as StudentWork;
    expect(lee.rounds.map((r) => r.status)).toEqual(["left", "finished"]);
    const fay = (await (await get(`/api/assignments/${assignmentId}/students/${ids.Fay}`, "token-a")).json()) as StudentWork;
    expect(fay.rounds[0].status).toBe("open");
    const dee = (await (await get(`/api/assignments/${assignmentId}/students/${ids.Dee}`, "token-a")).json()) as StudentWork;
    expect(dee.rounds[0]).toMatchObject({ status: "too_simple", size: 0, answers: [] });
    const jon = (await (await get(`/api/assignments/${assignmentId}/students/${ids.Jon}`, "token-a")).json()) as StudentWork;
    expect(jon.rounds[0].status).toBe("used_up");
  });
});

/** The app over a database that counts each query and each transaction the route makes. */
function countingApp() {
  const count = { queries: 0, transactions: 0 };
  const wrap = (d: Db): Db => ({
    query: (sql, values) => { count.queries++; return d.query(sql, values); },
    tx: (work) => { count.transactions++; return d.tx((inner) => work(wrap(inner))); },
  });
  const deps: Deps = {
    db: wrap(createDb(db.pool)),
    auth,
    engine,
    now: () => clock,
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "sb_publishable_test", languages: ["js"], trustProxy: false, version: "test" },
  };
  return { app: createApp(deps, { log: () => {} }), count };
}

describe("the board's cost, AC-4.5", () => {
  it("makes the same number of queries and transactions for 5 students and for 200, when no question has run out", async () => {
    const countFor = async (n: number, className: string) => {
      const { classId, assignmentId } = await assignmentFor(A, className);
      for (let i = 0; i < n; i++) {
        const s = await student(classId, `Student ${i}`);
        await seedRound(assignmentId, s.id, { n: 1, status: "finished", size: 3, right: i % 4 });
      }
      const counted = countingApp();
      const res = await counted.app.request(`/api/assignments/${assignmentId}/board`, { headers: { authorization: "Bearer token-a" } });
      expect(res.status).toBe(200);
      expect(((await res.json()) as Board).rows).toHaveLength(n);
      return { ...counted.count };
    };
    const five = await countFor(5, "Five");
    const many = await countFor(200, "Many");
    expect(many).toEqual(five);
    expect(many.transactions).toBe(0);
  }, 120000);
});

describe("the board matches one student's row, AC-4.1", () => {
  it("gives every kind of student the same row as rowOf", async () => {
    const { classId, assignmentId } = await assignmentFor(A, "Mixed");
    const seeds: [string, Seed[]][] = [
      ["No Round", []],
      ["Ready", [{ n: 1, status: "ready", size: 3 }]],
      ["Asking In Time", [{ n: 1, status: "asking", size: 3, openedAt: seconds(-10) }]],
      ["Asking Late", [{ n: 1, status: "asking", size: 3, openedAt: seconds(-200) }]],
      ["Revealed", [{ n: 1, status: "revealed", size: 3, right: 2 }]],
      ["Full", [{ n: 1, status: "finished", size: 3, right: 3 }]],
      ["Short", [{ n: 1, status: "finished", size: 2, right: 1 }]],
      ["Left", [{ n: 1, status: "left", size: 3 }, { n: 2, status: "finished", size: 3, right: 2 }]],
      ["Too Simple", [{ n: 1, status: "too_simple", size: 0 }]],
      ["Used Up", [{ n: 1, status: "used_up", size: 0 }]],
      ["Several", [{ n: 1, status: "finished", size: 3, right: 1 }, { n: 2, status: "finished", size: 2, right: 2 }, { n: 3, status: "ready", size: 3 }]],
    ];
    const ids: Record<string, string> = {};
    for (const [name, rounds] of seeds) {
      const s = await student(classId, name);
      ids[name] = s.id;
      for (const r of rounds) await seedRound(assignmentId, s.id, r);
    }
    // rowOf is the reference. It runs first, so a question that ran out is closed the same way the board closes it.
    const expected: Record<string, unknown> = {};
    for (const id of Object.values(ids)) expected[id] = await rowOf(createDb(db.pool), clock, assignmentId, id);
    const board = (await (await get(`/api/assignments/${assignmentId}/board`, "token-a")).json()) as Board;
    expect(board.rows).toHaveLength(seeds.length);
    for (const row of board.rows) expect(row, row.name).toEqual(expected[row.studentId]);
  });
});

describe("a question that ran out, AC-4.5", () => {
  it("is closed and stored once, also when two board requests arrive together", async () => {
    const { classId, assignmentId } = await assignmentFor(A, "Late");
    const s = await student(classId, "Late Lee");
    const roundId = await seedRound(assignmentId, s.id, { n: 1, status: "asking", size: 3, openedAt: seconds(-200) });
    const responses = await Promise.all([1, 2, 3].map(() => get(`/api/assignments/${assignmentId}/board`, "token-a")));
    for (const res of responses) expect(res.status).toBe(200);
    const answers = await db.pool.query<{ idx: number; timed_out: boolean; is_right: boolean }>(
      "select idx, timed_out, is_right from app.answers where round_id = $1 order by idx", [roundId],
    );
    expect(answers.rows).toEqual([{ idx: 0, timed_out: true, is_right: false }]);
    const round = await db.pool.query<{ status: string; right_count: number }>("select status, right_count from app.rounds where id = $1", [roundId]);
    expect(round.rows).toEqual([{ status: "revealed", right_count: 0 }]);
    const boards = await Promise.all(responses.map((res) => res.clone().json() as Promise<Board>));
    for (const board of boards) expect(board.rows.find((r) => r.studentId === s.id)?.verdict).toBe("not_finished");
  });
});
