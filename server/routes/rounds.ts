import { Hono, type Context } from "hono";
import { z } from "zod";
import type { Deps, Vars } from "../deps";
import { body, fail, requireStudent } from "../http";
import { answerQuestion, openQuestion, readRound, submitRound } from "../rounds";

const SubmitCode = z.object({ requestId: z.uuid(), code: z.string().max(6000) });
const SendAnswer = z.object({ chosen: z.array(z.string().max(100)).max(20).nullable() });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A path id that is not an id is simply not found, the same as one that does not exist. */
function idParam(c: Context, name: string): string {
  const value = c.req.param(name);
  if (!value || !UUID.test(value)) fail("not_found", "Not found.");
  return value;
}

/** The question number in the path. Anything but a whole number is not the question the round is on. */
function indexParam(c: Context): number {
  const text = c.req.param("index") ?? "";
  if (!/^\d+$/.test(text)) fail("wrong_step", "That question is not the next one. Reload the round.");
  const value = Number(text);
  if (!Number.isInteger(value)) fail("wrong_step", "That question is not the next one. Reload the round.");
  return value;
}

function studentOf(c: Context): { id: string; classId: string; name: string } {
  const student = c.get("student");
  if (!student) fail("sign_in", "Join the class again to continue.");
  return student;
}

/** Rounds of a student. Every route needs the student's token, and every query is limited to that student. */
export function roundRoutes(deps: Deps) {
  const app = new Hono<{ Variables: Partial<Vars> }>();
  const student = requireStudent(deps.db);

  app.post("/assignments/:id/rounds", student, async (c) => {
    const who = studentOf(c);
    const assignmentId = idParam(c, "id");
    const input = await body(SubmitCode)(c);
    return c.json(await submitRound(deps, who, assignmentId, input), 201);
  });

  app.get("/rounds/:id", student, async (c) => {
    return c.json(await readRound(deps, studentOf(c).id, idParam(c, "id")), 200);
  });

  app.post("/rounds/:id/questions/:index/open", student, async (c) => {
    return c.json(await openQuestion(deps, studentOf(c).id, idParam(c, "id"), indexParam(c)), 200);
  });

  app.post("/rounds/:id/questions/:index/answer", student, async (c) => {
    const input = await body(SendAnswer)(c);
    return c.json(await answerQuestion(deps, studentOf(c).id, idParam(c, "id"), indexParam(c), input.chosen), 200);
  });

  return app;
}
