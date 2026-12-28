// Tests only. Runs the JavaScript pack in this process, with no sandbox. The browser and the server each use their own sandbox.
import { jsPack } from "../../src/engine/js/pack";
import { makeRound } from "../../src/engine/core";
import { Refusal, type Executor, type ExecRequest, type Prepared, type Program, type Ran, type Step } from "../../src/engine/contract";
import type { Question } from "../../src/types";

export const runDirect = async (request: ExecRequest): Promise<Prepared | Ran | Step[][]> => {
  if (request.lang !== "js") throw new Refusal("language_off", "Python is not available here yet.");
  if (request.op === "prepare") return jsPack.prepare(request.code, request.calls);
  if (request.op === "run") return jsPack.run(request.programs, request.calls);
  return jsPack.trace(request.programs, request.calls, request.spots);
};

export const direct = runDirect as Executor;

/** The three questions for this code, or the reason there are not three. Same as the practice pages ask. */
export async function roundOf(code: string, calls: string[], asked: string[] = []): Promise<Question[]> {
  const program: Program = { lang: "js", code, calls };
  const r = await makeRound(direct, program, asked);
  if (r.kind !== "full") throw new Error(r.kind === "none" ? r.reason : "short");
  return r.questions;
}

export { samples } from "../../src/samples";
