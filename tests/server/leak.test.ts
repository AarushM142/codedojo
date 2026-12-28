// @vitest-environment node
// Held answers: no response may hold an answer, its evidence or its why before that question is locked in.
// Every raw response body of a full round is searched, not the parsed object.
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../server/app";
import { createDb } from "../../server/db";
import type { Engine } from "../../server/deps";
import { makeRound as realRound } from "../../src/engine/core";
import { direct } from "../engine/direct";
import { createBrowserRoles, migrate, newTestDb, type TestDb } from "./harness";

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
/** The keys a question may have before it is locked in (toPublic). */
const PUBLIC_KEYS = ["file", "id", "kind", "mode", "options", "prompt", "snippet"].sort();

let db: TestDb;
let app: ReturnType<typeof createApp>;
const engine: Engine = {
  explore: async () => { throw new Error("unused"); },
  makeRound: async (program, asked) => realRound(direct, program, asked),
  healthy: async () => true,
};
let clock = new Date("2026-12-28T12:00:00Z");

beforeAll(async () => {
  db = await newTestDb();
  await createBrowserRoles(db.pool);
  await migrate(db.pool);
  app = createApp({
    db: createDb(db.pool),
    auth: { instructor: async () => null },
    engine,
    now: () => clock,
    config: { supabaseUrl: "https://project.example.test", supabasePublishableKey: "k", languages: ["js"], trustProxy: false, version: "test" },
  }, { log: () => {} });
}, 120000);
afterAll(async () => { await db?.close(); });

async function student(): Promise<{ assignmentId: string; token: string; studentId: string }> {
  const cls = await db.pool.query<{ id: string }>(
    "insert into app.classes (owner_id, name, join_code) values (gen_random_uuid(), 'Class', $1) returning id",
    [randomCode()],
  );
  const asg = await db.pool.query<{ id: string }>(
    "insert into app.assignments (class_id, title, lang, calls) values ($1, 'Palindromes', 'js', $2) returning id",
    [cls.rows[0].id, CALLS],
  );
  const token = randomUUID() + randomUUID();
  const stu = await db.pool.query<{ id: string }>(
    "insert into app.students (class_id, name, name_key, token_hash) values ($1, 'Ann', 'ann', $2) returning id",
    [cls.rows[0].id, createHash("sha256").update(token).digest("hex")],
  );
  return { assignmentId: asg.rows[0].id, token, studentId: stu.rows[0].id };
}

interface Stored { id: string; questions: { id: string; kind: string; answer: string[]; evidence: string[]; why?: string[]; options: { id: string }[] }[]; size: number }

/** One raw response: its text and the parsed body. */
async function send(method: string, path: string, token: string, payload?: unknown) {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  if (payload !== undefined) headers["content-type"] = "application/json";
  const res = await app.request(path, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
  return { status: res.status, text: await res.text() };
}

/** The first sentence of each question's evidence and why, as they would appear in JSON text. */
function secretsOf(q: Stored["questions"][number]): string[] {
  return [...q.evidence, ...(q.why ?? [])].map((s) => JSON.stringify(s).slice(1, -1));
}

/** Every response, of every kind, must hide what is not locked in yet. `locked` is how many are locked in now. */
function expectHidden(text: string, stored: Stored, lockedCount: number) {
  // Only locked entries may carry these keys, and each locked entry carries exactly one of each.
  expect(text.split('"evidence":').length - 1).toBe(lockedCount);
  expect(text.split('"why":').length - 1).toBeLessThanOrEqual(lockedCount);
  expect(text.split('"answer":').length - 1).toBe(lockedCount);
  // A sentence can be shared with a locked question, and that one is allowed to show. Only sentences of the rest are checked.
  const shown = new Set(stored.questions.slice(0, lockedCount).flatMap(secretsOf));
  for (const q of stored.questions.slice(lockedCount)) {
    for (const secret of secretsOf(q)) if (!shown.has(secret)) expect(text).not.toContain(secret);
  }
}

function randomCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join("");
}

/** The public keys only, for a question in a response. */
function expectPublicQuestion(q: Record<string, unknown>) {
  expect(Object.keys(q).sort()).toEqual(PUBLIC_KEYS.filter((k) => k !== "file" || "file" in q));
}

describe("held answers never reach a student before they lock in (AC-3.1)", () => {
  it("searches the raw body of every response in a full round", async () => {
    const s = await student();
    const submitted = await send("POST", `/api/assignments/${s.assignmentId}/rounds`, s.token, { requestId: randomUUID(), code: CODE });
    expect(submitted.status).toBe(201);
    expect(submitted.text).not.toContain('"answer":');
    const roundId: string = JSON.parse(submitted.text).round.id;
    const stored = (await db.pool.query<Stored>("select id, questions, size from app.rounds where id = $1", [roundId])).rows[0];
    expect(stored.size).toBe(3);
    for (const q of stored.questions) expect(["calls", "value", "plain"]).toContain(q.kind);

    // Before anything is opened the whole round is hidden.
    expectHidden(submitted.text, stored, 0);
    expect(submitted.text).toContain('"asking":null');

    for (let i = 0; i < 3; i++) {
      const opened = await send("POST", `/api/rounds/${roundId}/questions/${i}/open`, s.token);
      expect(opened.status).toBe(200);
      expectHidden(opened.text, stored, i);
      const body = JSON.parse(opened.text);
      expectPublicQuestion(body.asking.question);
      expect(body.asking.question.id).toBe(stored.questions[i].id);
      expect(body.locked).toHaveLength(i);

      const chosen = stored.questions[i].answer;
      const answered = await send("POST", `/api/rounds/${roundId}/questions/${i}/answer`, s.token, { chosen });
      expect(answered.status).toBe(200);
      expectHidden(answered.text, stored, i + 1);
      expect(JSON.parse(answered.text).locked).toHaveLength(i + 1);
      const read = await send("GET", `/api/rounds/${roundId}`, s.token);
      expectHidden(read.text, stored, i + 1);
    }
  });

  it("gives an open question with no answer, evidence or why", async () => {
    const s = await student();
    const submitted = await send("POST", `/api/assignments/${s.assignmentId}/rounds`, s.token, { requestId: randomUUID(), code: CODE });
    const roundId: string = JSON.parse(submitted.text).round.id;
    const stored = (await db.pool.query<Stored>("select id, questions, size from app.rounds where id = $1", [roundId])).rows[0];
    const opened = await send("POST", `/api/rounds/${roundId}/questions/0/open`, s.token);
    const question = JSON.parse(opened.text).asking.question;
    expect(question).not.toHaveProperty("answer");
    expect(question).not.toHaveProperty("evidence");
    expect(question).not.toHaveProperty("why");
  });
});
