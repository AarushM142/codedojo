// The round transactions (ARCHITECTURE.md, "One round, start to finish" and "Database").
// Every change to a round takes the row with `for update` first. The clock is `deps.now()`, passed in as a value.
import { Refusal, type Program, type RoundResult } from "../src/engine/contract";
import type { Question } from "../src/types";
import { toPublic } from "../src/engine/public";
import type { BoardRow, LockedAnswer, RoundView, Submitted } from "../src/class/api";
import { verdictOf, type RoundFact, type RoundStatus } from "../src/class/verdict";
import { fail } from "./http";
import type { Db, Deps } from "./deps";

/** The browser's 90 seconds, and 3 more for the network. An answer after 93 seconds is out of time. */
const ANSWER_SECONDS = 90;
const LATE_AFTER_SECONDS = 93;

const COLUMNS = "id, assignment_id, student_id, request_id, n, status, questions, size, current, opened_at, right_count, finished_at";

export interface RoundRow {
  id: string; assignment_id: string; student_id: string; request_id: string; n: number;
  status: RoundStatus; questions: Question[]; size: number; current: number;
  opened_at: Date | null; right_count: number; finished_at: Date | null;
}
interface AnswerRow { idx: number; chosen: string[]; is_right: boolean; seconds: number; timed_out: boolean }
interface Student { id: string; classId: string; name: string }
interface Assignment { id: string; class_id: string; lang: Program["lang"]; calls: string[]; closes_at: Date | null; archived_at: Date | null }

/** One press of "Submit" per request id. A retry that comes while the code is still running waits for the same result. */
const making = new Map<string, { requestId: string; assignmentId: string; done: Promise<Submitted> }>();

const CLASS_NONE = {
  too_simple: "Your code is handed in. It is too short to ask about, so your instructor will talk to you about it in person.",
  used_up_after_finish: "There are no new questions left about this code. Your first finished round still counts.",
  used_up: "There are no new questions left about this code. Ask your instructor what to do next.",
} as const;

async function findAssignment(db: Db, assignmentId: string, classId: string): Promise<Assignment> {
  const rows = await db.query<Assignment>(
    `select a.id, a.class_id, a.lang, a.calls, a.closes_at, c.archived_at
       from app.assignments a join app.classes c on c.id = a.class_id
      where a.id = $1 and a.class_id = $2`,
    [assignmentId, classId],
  );
  if (!rows[0]) fail("not_found", "Not found.");
  return rows[0];
}

const closed = (a: Assignment, now: Date) => a.closes_at !== null && a.closes_at.getTime() <= now.getTime();

/** Every question already made for this student and assignment, in any round. Used-up ids count too. */
async function askedIds(db: Db, assignmentId: string, studentId: string): Promise<string[]> {
  const rows = await db.query<{ questions: Question[] }>(
    "select questions from app.rounds where assignment_id = $1 and student_id = $2",
    [assignmentId, studentId],
  );
  return rows.flatMap((r) => r.questions.map((q) => q.id));
}

async function noneMessage(db: Db, row: RoundRow): Promise<string> {
  if (row.status === "too_simple") return CLASS_NONE.too_simple;
  const finished = await db.query("select 1 from app.rounds where assignment_id = $1 and student_id = $2 and status = 'finished' limit 1", [row.assignment_id, row.student_id]);
  return finished.length > 0 ? CLASS_NONE.used_up_after_finish : CLASS_NONE.used_up;
}

/** Makes a round for the code, or stores the reason it cannot have one. Runs the engine outside the transaction. */
export async function submitRound(deps: Deps, student: Student, assignmentId: string, input: { requestId: string; code: string }): Promise<Submitted> {
  const pending = making.get(student.id);
  if (pending) {
    // The same request id for another assignment is not this round. It is not found, as it is once made.
    if (pending.requestId === input.requestId && pending.assignmentId !== assignmentId) fail("not_found", "Not found.");
    if (pending.requestId !== input.requestId) fail("round_running", "Your code is still being checked. Wait for it to finish.");
    return pending.done;
  }
  const done = makeRound(deps, student, assignmentId, input);
  making.set(student.id, { requestId: input.requestId, assignmentId, done });
  try {
    return await done;
  } finally {
    making.delete(student.id);
  }
}

async function makeRound(deps: Deps, student: Student, assignmentId: string, input: { requestId: string; code: string }): Promise<Submitted> {
  const { db } = deps;
  let now = deps.now();
  const assignment = await findAssignment(db, assignmentId, student.classId);

  const earlier = await db.query<RoundRow>(`select ${COLUMNS} from app.rounds where student_id = $1 and request_id = $2`, [student.id, input.requestId]);
  if (earlier[0]) {
    if (earlier[0].assignment_id !== assignment.id) fail("not_found", "Not found.");
    return replyFor(deps, earlier[0]);
  }
  if (assignment.archived_at) fail("class_archived", "This class is closed. Ask your instructor.");
  if (closed(assignment, now)) fail("assignment_closed", "This assignment is closed. Ask your instructor.");

  const asked = await askedIds(db, assignment.id, student.id);
  const program: Program = { lang: assignment.lang, code: input.code, calls: assignment.calls };
  let result: RoundResult;
  try {
    result = await deps.engine.makeRound(program, asked);
  } catch (error) {
    if (error instanceof Refusal) fail("code_unusable", error.message);
    throw error;
  }
  // The engine can take a while. The round is closed or kept by the time it finished, so read the clock again.
  now = deps.now();

  const row = await db.tx(async (tx) => {
    await tx.query("select id from app.students where id = $1 for update", [student.id]);
    const [checked] = await tx.query<{ closes_at: Date | null; archived_at: Date | null }>(
      `select a.closes_at, c.archived_at from app.assignments a join app.classes c on c.id = a.class_id
        where a.id = $1 for share of a`,
      [assignment.id],
    );
    if (!checked) fail("not_found", "Not found.");
    if (checked.archived_at) fail("class_archived", "This class is closed. Ask your instructor.");
    if (closed({ ...assignment, closes_at: checked.closes_at }, now)) fail("assignment_closed", "This assignment is closed. Ask your instructor.");

    await tx.query(
      "update app.rounds set status = 'left' where assignment_id = $1 and student_id = $2 and status in ('ready', 'asking', 'revealed')",
      [assignment.id, student.id],
    );
    const [{ n }] = await tx.query<{ n: number }>(
      "select coalesce(max(n), 0) + 1 as n from app.rounds where assignment_id = $1 and student_id = $2",
      [assignment.id, student.id],
    );
    const shape = shapeOf(result);
    const [inserted] = await tx.query<RoundRow>(
      `insert into app.rounds (assignment_id, student_id, request_id, n, status, code, questions, size, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning ${COLUMNS}`,
      [assignment.id, student.id, input.requestId, n, shape.status, input.code, JSON.stringify(shape.questions), shape.size, now],
    );
    return inserted;
  });
  return replyFor(deps, row);
}

function shapeOf(result: RoundResult): { status: RoundStatus; size: number; questions: Question[] } {
  if (result.kind === "full") return { status: "ready", size: 3, questions: result.questions };
  if (result.kind === "short") return { status: "ready", size: 2, questions: result.questions };
  return { status: result.reason, size: 0, questions: [] };
}

/** The reply for a stored round: its view while it runs, or the reason it has none. */
async function replyFor(deps: Deps, row: RoundRow): Promise<Submitted> {
  if (row.size === 0) {
    const reason = row.status === "too_simple" ? "too_simple" : "used_up";
    return { kind: "none", reason, message: await noneMessage(deps.db, row) };
  }
  return { kind: "round", round: await readRound(deps, row.student_id, row.id) };
}

async function lockRound(tx: Db, roundId: string, studentId: string): Promise<RoundRow> {
  const [row] = await tx.query<RoundRow>(`select ${COLUMNS} from app.rounds where id = $1 and student_id = $2 for update`, [roundId, studentId]);
  if (!row || row.size === 0) fail("not_found", "Not found.");
  return row;
}

/** Whether a question has run out of time at `now`. The one time rule: settle() and boardRows() both use it. */
export function ranOut(row: Pick<RoundRow, "status" | "opened_at">, now: Date): boolean {
  if (row.status !== "asking" || !row.opened_at) return false;
  return (now.getTime() - row.opened_at.getTime()) / 1000 > LATE_AFTER_SECONDS;
}

/** Locks in a question that ran out of time. Read and write happen under the caller's row lock. */
export async function settle(tx: Db, now: Date, row: RoundRow): Promise<RoundRow> {
  if (!ranOut(row, now)) return row;
  return lockIn(tx, now, row, { chosen: [], right: false, seconds: ANSWER_SECONDS, timedOut: true });
}

async function lockIn(tx: Db, now: Date, row: RoundRow, a: { chosen: string[]; right: boolean; seconds: number; timedOut: boolean }): Promise<RoundRow> {
  await tx.query(
    "insert into app.answers (round_id, idx, chosen, is_right, seconds, timed_out, at) values ($1, $2, $3, $4, $5, $6, $7)",
    [row.id, row.current, a.chosen, a.right, a.seconds, a.timedOut, now],
  );
  const last = row.current === row.size - 1;
  const status: RoundStatus = last ? "finished" : "revealed";
  const rightCount = row.right_count + (a.right ? 1 : 0);
  const finishedAt = last ? now : null;
  await tx.query("update app.rounds set status = $2, right_count = $3, finished_at = $4 where id = $1", [row.id, status, rightCount, finishedAt]);
  return { ...row, status, right_count: rightCount, finished_at: finishedAt };
}

/** The view for the student. Only the open question, and only locked answers, ever leave the server. */
async function viewOf(tx: Db, now: Date, row: RoundRow): Promise<RoundView> {
  const answers = await tx.query<AnswerRow>("select idx, chosen, is_right, seconds, timed_out from app.answers where round_id = $1 order by idx", [row.id]);
  const locked: LockedAnswer[] = answers.map((a) => {
    const q = row.questions[a.idx];
    return {
      index: a.idx, question: toPublic(q), chosen: a.chosen, answer: q.answer, right: a.is_right, timedOut: a.timed_out,
      seconds: a.seconds, evidence: q.evidence, why: q.why ?? [],
    };
  });
  const asking = row.status === "asking" && row.opened_at
    ? { question: toPublic(row.questions[row.current]), secondsLeft: Math.max(0, ANSWER_SECONDS - Math.floor((now.getTime() - row.opened_at.getTime()) / 1000)) }
    : null;
  return {
    id: row.id, assignmentId: row.assignment_id, n: row.n, size: row.size as 2 | 3, short: row.size === 2,
    // A round with size 0 never reaches here, so the status is one of the five a view shows.
    status: row.status as RoundView["status"], current: row.current, asking, locked,
  };
}

/** Reads a round for its student. A question that ran out meanwhile is locked in first. */
export async function readRound(deps: Deps, studentId: string, roundId: string): Promise<RoundView> {
  const now = deps.now();
  return deps.db.tx(async (tx) => {
    const row = await settle(tx, now, await lockRound(tx, roundId, studentId));
    return viewOf(tx, now, row);
  });
}

/** Starts the clock on question `index`. Asking it again returns it with the time left. */
export async function openQuestion(deps: Deps, studentId: string, roundId: string, index: number): Promise<RoundView> {
  const now = deps.now();
  return deps.db.tx(async (tx) => {
    const row = await settle(tx, now, await lockRound(tx, roundId, studentId));
    if (row.status === "asking" && index === row.current) return viewOf(tx, now, row);
    const expected = row.status === "ready" ? 0 : row.status === "revealed" ? row.current + 1 : -1;
    if (index !== expected || index >= row.size) fail("wrong_step", "That question is not the next one. Reload the round.");
    await tx.query("update app.rounds set status = 'asking', current = $2, opened_at = $3 where id = $1", [row.id, index, now]);
    return viewOf(tx, now, { ...row, status: "asking", current: index, opened_at: now });
  });
}

function sameSet(a: string[], b: string[]): boolean {
  const x = [...a].sort(), y = [...b].sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

/** Locks in the answer to question `index`. A second answer to a locked question returns what was stored first. */
export async function answerQuestion(deps: Deps, studentId: string, roundId: string, index: number, chosen: string[] | null): Promise<RoundView> {
  const now = deps.now();
  return deps.db.tx(async (tx) => {
    const row = await settle(tx, now, await lockRound(tx, roundId, studentId));
    if (index < 0 || index >= row.size) fail("wrong_step", "That question is not the next one. Reload the round.");
    const [stored] = await tx.query("select 1 from app.answers where round_id = $1 and idx = $2", [row.id, index]);
    if (stored) return viewOf(tx, now, row);
    // Only the open, unlocked question has options to check. Any other index gets the same answer, whatever it sends.
    if (row.status !== "asking" || index !== row.current || !row.opened_at) fail("wrong_step", "That question is not the next one. Reload the round.");
    const question = row.questions[index];
    if (chosen !== null && !validChoice(question, chosen)) fail("bad_request", "Choose one of the options shown.");
    const elapsed = (now.getTime() - row.opened_at.getTime()) / 1000;
    const timedOut = chosen === null;
    const picked = chosen ?? [];
    const locked = await lockIn(tx, now, row, {
      chosen: picked,
      right: !timedOut && sameSet(picked, question.answer),
      seconds: timedOut ? ANSWER_SECONDS : Math.min(ANSWER_SECONDS, Math.floor(elapsed)),
      timedOut,
    });
    return viewOf(tx, now, locked);
  });
}

function validChoice(q: Question, chosen: string[]): boolean {
  const ids = new Set(q.options.map((o) => o.id));
  const unique = new Set(chosen).size === chosen.length;
  if (!unique || !chosen.every((c) => ids.has(c))) return false;
  return q.mode === "single" ? chosen.length === 1 : chosen.length >= 1;
}

/** One student's row on the board. Reading it closes questions that ran out, with the same lock as an answer. */
export async function rowOf(db: Db, now: Date, assignmentId: string, studentId: string): Promise<BoardRow> {
  return db.tx(async (tx) => {
    const rows = await tx.query<RoundRow>(`select ${COLUMNS} from app.rounds where assignment_id = $1 and student_id = $2 order by n for update`, [assignmentId, studentId]);
    const facts: RoundFact[] = [];
    for (const row of rows) {
      const settled = await settle(tx, now, row);
      facts.push({ n: settled.n, status: settled.status, size: settled.size as 0 | 2 | 3, right: settled.right_count });
    }
    const [student] = await tx.query<{ name: string }>("select name from app.students where id = $1", [studentId]);
    return { studentId, name: student?.name ?? "", ...verdictOf(facts) };
  });
}

/** The pool in server/main.ts holds 5 connections. A board never asks for more than that at once. */
const BOARD_AT_ONCE = 5;

interface BoardLine {
  id: string; name: string; n: number | null; status: RoundStatus | null; size: number | null; right_count: number | null; opened_at: Date | null;
}

/** Runs `work` on each item, at most `limit` at a time. The results keep the order of `items`. */
async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]);
    }
  });
  await Promise.all(lanes);
  return out;
}

/**
 * Every student's row on the board, read in one query. A student with a question that ran out goes through rowOf, which closes it.
 * The rows are the ones rowOf gives one at a time. The caller sorts them.
 */
export async function boardRows(db: Db, now: Date, assignmentId: string, classId: string): Promise<BoardRow[]> {
  const lines = await db.query<BoardLine>(
    `select s.id, s.name, r.n, r.status, r.size, r.right_count, r.opened_at
       from app.students s left join app.rounds r on r.student_id = s.id and r.assignment_id = $1
      where s.class_id = $2`,
    [assignmentId, classId],
  );
  const students = new Map<string, { name: string; facts: RoundFact[]; late: boolean }>();
  for (const line of lines) {
    let student = students.get(line.id);
    if (!student) {
      student = { name: line.name, facts: [], late: false };
      students.set(line.id, student);
    }
    if (line.n === null || line.status === null || line.size === null || line.right_count === null) continue;
    student.facts.push({ n: line.n, status: line.status, size: line.size as 0 | 2 | 3, right: line.right_count });
    if (ranOut({ status: line.status, opened_at: line.opened_at }, now)) student.late = true;
  }
  const late = [...students].filter(([, s]) => s.late).map(([id]) => id);
  const closed = await mapLimited(late, BOARD_AT_ONCE, (id) => rowOf(db, now, assignmentId, id));
  const settled = [...students].filter(([, s]) => !s.late).map(([id, s]) => ({ studentId: id, name: s.name, ...verdictOf(s.facts) }));
  return [...settled, ...closed];
}
