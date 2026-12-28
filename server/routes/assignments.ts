import { Hono } from "hono";
import { z } from "zod";
import { countFullRounds } from "../../src/engine/core";
import { Refusal, type Program } from "../../src/engine/contract";
import type { Deps, Vars } from "../deps";
import { Busy } from "../deps";
import { body, fail, requireInstructor } from "../http";
import { ASSIGNMENT_INFO, idOf, instructorOf, ownedClass, toAssignmentInfo, type AssignmentRow } from "./classes";

const LANG = z.enum(["js", "python"]);
const CALL = z.string().trim().min(1).max(200);
const CALLS = z.array(CALL).min(2).max(5).refine((calls) => new Set(calls).size === calls.length, "no two calls the same");
const MODEL = z.string().max(6000);
const TITLE = z.string().trim().min(1).max(100);
const INSTRUCTIONS = z.string().max(1000);
const CLOSES_AT = z.iso.datetime();

const TryRequest = z.object({ lang: LANG, calls: CALLS, model: MODEL });
const CreateAssignment = z.object({
  title: TITLE, instructions: INSTRUCTIONS, lang: LANG, calls: CALLS, closesAt: CLOSES_AT.nullable(), model: MODEL,
});
const ChangeAssignment = z.object({
  title: TITLE.optional(), instructions: INSTRUCTIONS.optional(), lang: LANG.optional(), calls: CALLS.optional(),
  closesAt: CLOSES_AT.nullable().optional(), model: MODEL.optional(),
});

/** One "Try it" or one save at a time for each instructor. Shared by every route here. */
const running = new Set<string>();
async function oneAtATime<T>(owner: string, work: () => Promise<T>): Promise<T> {
  if (running.has(owner)) throw new Busy(10);
  running.add(owner);
  try {
    return await work();
  } finally {
    running.delete(owner);
  }
}

/** Runs the model with these calls and counts its full rounds. A model that will not run is a plain 422. */
async function fullRoundsOf(deps: Deps, program: Program): Promise<number> {
  try {
    return countFullRounds(await deps.engine.explore(program, "instructor"));
  } catch (error) {
    if (error instanceof Refusal) fail("code_unusable", error.message);
    throw error;
  }
}

function pluralRounds(n: number): string {
  return `${n} full ${n === 1 ? "round" : "rounds"}`;
}

function tryMessage(n: number): string {
  if (n >= 2) return `Enough: these calls give ${pluralRounds(n)} of three new questions.`;
  return `Not enough: these calls give ${pluralRounds(n)} of three new questions, and two are needed. Try calls that reach more parts of the code.`;
}

/** Refuses a model that gives fewer than two full rounds. Used when an assignment is saved or its calls change. */
function tooFew(n: number): never {
  fail("too_few_rounds", `This gives ${pluralRounds(n)} of three new questions, and two are needed. Try calls that reach more parts of the code.`);
}

export function assignmentRoutes(deps: Deps) {
  const app = new Hono<{ Variables: Partial<Vars> }>();
  const guard = requireInstructor(deps.auth);

  app.post("/try", guard, async (c) => {
    const owner = instructorOf(c);
    const input = await body(TryRequest)(c);
    const fullRounds = await oneAtATime(owner, () => fullRoundsOf(deps, { lang: input.lang, code: input.model, calls: input.calls }));
    return c.json({ fullRounds, enough: fullRounds >= 2, message: tryMessage(fullRounds) });
  });

  app.post("/classes/:id/assignments", guard, async (c) => {
    const owner = instructorOf(c);
    const classId = idOf(c.req.param("id"));
    await ownedClass(deps, owner, classId);
    const input = await body(CreateAssignment)(c);
    const fullRounds = await oneAtATime(owner, () => fullRoundsOf(deps, { lang: input.lang, code: input.model, calls: input.calls }));
    if (fullRounds < 2) tooFew(fullRounds);
    // The owner check is repeated in the same statement, so a class deleted meanwhile gives not_found. The model is not saved.
    const rows = await deps.db.query<{ id: string }>(
      `insert into app.assignments (class_id, title, instructions, lang, calls, closes_at)
       select c.id, $2, $3, $4, $5, $6 from app.classes c where c.id = $1 and c.owner_id = $7
       returning id`,
      [classId, input.title, input.instructions, input.lang, input.calls, input.closesAt, owner],
    );
    if (!rows[0]) fail("not_found", "Not found.");
    const saved = await deps.db.query<AssignmentRow>(`${ASSIGNMENT_INFO} where a.id = $1`, [rows[0].id]);
    return c.json(toAssignmentInfo(saved[0], deps.now()), 201);
  });

  app.patch("/assignments/:id", guard, async (c) => {
    const owner = instructorOf(c);
    const id = idOf(c.req.param("id"));
    const found = await deps.db.query<AssignmentRow>(
      `${ASSIGNMENT_INFO} join app.classes c on c.id = a.class_id where a.id = $1 and c.owner_id = $2`,
      [id, owner],
    );
    if (!found[0]) fail("not_found", "Not found.");
    const current = found[0];
    const input = await body(ChangeAssignment)(c);

    const calls = input.calls ?? current.calls;
    const lang = input.lang ?? current.lang;
    const changesCode = JSON.stringify(calls) !== JSON.stringify(current.calls) || lang !== current.lang;
    if (changesCode && current.started) {
      fail("locked", "A student has already started this assignment, so its example calls and language cannot change.");
    }
    if (changesCode) {
      if (input.model === undefined) fail("bad_request", "Send the model with new calls or a new language, so Try it can check them.");
      const fullRounds = await oneAtATime(owner, () => fullRoundsOf(deps, { lang, code: input.model as string, calls }));
      if (fullRounds < 2) tooFew(fullRounds);
    }

    await deps.db.tx(async (tx) => {
      // The row lock stops a student from starting a round while the calls change. Same lock as creating a round.
      const locked = await tx.query<{ started: boolean }>(
        "select exists (select 1 from app.rounds r where r.assignment_id = a.id) as started from app.assignments a where a.id = $1 for update",
        [id],
      );
      if (!locked[0]) fail("not_found", "Not found.");
      if (changesCode && locked[0].started) {
        fail("locked", "A student has already started this assignment, so its example calls and language cannot change.");
      }
      const sets: string[] = [];
      const values: unknown[] = [];
      const set = (column: string, value: unknown) => {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      };
      if (input.title !== undefined) set("title", input.title);
      if (input.instructions !== undefined) set("instructions", input.instructions);
      if (input.lang !== undefined) set("lang", input.lang);
      if (input.calls !== undefined) set("calls", input.calls);
      if (input.closesAt !== undefined) set("closes_at", input.closesAt);
      if (sets.length === 0) return;
      values.push(id);
      await tx.query(`update app.assignments set ${sets.join(", ")} where id = $${values.length}`, values);
    });

    const saved = await deps.db.query<AssignmentRow>(`${ASSIGNMENT_INFO} where a.id = $1`, [id]);
    return c.json(toAssignmentInfo(saved[0], deps.now()));
  });

  return app;
}
