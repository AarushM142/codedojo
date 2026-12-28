import { Hono } from "hono";
import type { Board, BoardRow, LockedAnswer, StudentWork } from "../../src/class/api";
import type { Question } from "../../src/types";
import { toPublic } from "../../src/engine/public";
import type { Deps, Vars } from "../deps";
import { fail, requireInstructor } from "../http";
import { rowOf } from "../rounds";
import { ASSIGNMENT_INFO, idOf, instructorOf, iso, toAssignmentInfo, type AssignmentRow } from "./classes";

interface RoundDetail {
  id: string; n: number; created_at: Date; code: string; status: string; questions: Question[]; size: number; right_count: number;
}
interface AnswerDetail { round_id: string; idx: number; chosen: string[]; is_right: boolean; seconds: number; timed_out: boolean }

/** The assignment and its class name, if this instructor owns the class. Anyone else gets the same not_found. */
async function ownedAssignment(deps: Deps, owner: string, id: string): Promise<{ assignment: AssignmentRow; className: string }> {
  const found = await deps.db.query<AssignmentRow>(
    `${ASSIGNMENT_INFO} join app.classes c on c.id = a.class_id where a.id = $1 and c.owner_id = $2`,
    [id, owner],
  );
  if (!found[0]) fail("not_found", "Not found.");
  const [cls] = await deps.db.query<{ name: string }>("select name from app.classes where id = $1", [found[0].class_id]);
  return { assignment: found[0], className: cls?.name ?? "" };
}

/** A round's state as the instructor sees it. Open means ready, asking or revealed. */
function statusOf(status: string): StudentWork["rounds"][number]["status"] {
  return status === "ready" || status === "asking" || status === "revealed" ? "open" : (status as StudentWork["rounds"][number]["status"]);
}

/** The board and one student's work for the instructor who owns the class. */
export function boardRoutes(deps: Deps) {
  const app = new Hono<{ Variables: Partial<Vars> }>();
  const guard = requireInstructor(deps.auth);

  app.get("/assignments/:id/board", guard, async (c) => {
    const owner = instructorOf(c);
    const { assignment, className } = await ownedAssignment(deps, owner, idOf(c.req.param("id")));
    const now = deps.now();
    const students = await deps.db.query<{ id: string }>("select id from app.students where class_id = $1", [assignment.class_id]);
    const rows: BoardRow[] = [];
    for (const student of students) rows.push(await rowOf(deps.db, now, assignment.id, student.id));
    rows.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    const board: Board = { assignment: toAssignmentInfo(assignment, now), className, rows, at: iso(now) };
    return c.json(board, 200);
  });

  app.get("/assignments/:id/students/:studentId", guard, async (c) => {
    const owner = instructorOf(c);
    const { assignment } = await ownedAssignment(deps, owner, idOf(c.req.param("id")));
    const studentId = idOf(c.req.param("studentId"));
    const [student] = await deps.db.query<{ id: string; name: string }>(
      "select id, name from app.students where id = $1 and class_id = $2",
      [studentId, assignment.class_id],
    );
    if (!student) fail("not_found", "Not found.");
    const now = deps.now();
    // Reading the row closes a question that ran out, so the rounds are read after it.
    const row = await rowOf(deps.db, now, assignment.id, studentId);
    const rounds = await deps.db.query<RoundDetail>(
      `select id, n, created_at, code, status, questions, size, right_count from app.rounds
        where assignment_id = $1 and student_id = $2 order by n`,
      [assignment.id, studentId],
    );
    const answers = rounds.length === 0 ? [] : await deps.db.query<AnswerDetail>(
      "select round_id, idx, chosen, is_right, seconds, timed_out from app.answers where round_id = any($1) order by round_id, idx",
      [rounds.map((r) => r.id)],
    );
    const work: StudentWork = {
      student: { id: student.id, name: student.name },
      assignment: toAssignmentInfo(assignment, now),
      row,
      rounds: rounds.map((r) => ({
        n: r.n, at: iso(r.created_at), code: r.code, status: statusOf(r.status),
        size: r.size as 0 | 2 | 3, right: r.right_count,
        answers: answers.filter((a) => a.round_id === r.id).map((a): LockedAnswer => {
          const q = r.questions[a.idx];
          return {
            index: a.idx, question: toPublic(q), chosen: a.chosen, answer: q.answer, right: a.is_right, timedOut: a.timed_out,
            seconds: a.seconds, evidence: q.evidence, why: q.why ?? [],
          };
        }),
      })),
    };
    return c.json(work, 200);
  });

  return app;
}
