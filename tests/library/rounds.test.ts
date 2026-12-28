// AC-5.2: every item that ships gives two full rounds of three new questions, counted as "Try it" counts them.
import { describe, expect, it } from "vitest";
import { countFullRounds, explore } from "../../src/engine/core";
import type { ExecRequest, Executor, Program, Ran } from "../../src/engine/contract";
import { library } from "../../src/library/items";
import { compile } from "../../src/runner/compile";
import { direct, runDirect } from "../engine/direct";

const compiles = (code: string) => { try { compile("code.ts", code, true); return true; } catch { return false; } };

/**
 * Counts the rounds, and the changes the pack gave no result for although they compile: the clock ended them,
 * or the round's steps or time ran out first. Either way the questions could differ on another computer.
 */
async function check(program: Program, exec: Executor = direct) {
  let notRun = 0;
  const watched = (async (request: ExecRequest) => {
    const reply = await (exec as typeof runDirect)(request);
    if (request.op === "run") notRun = (reply as Ran).outcomes.filter((o, i) => !o && compiles(request.programs[i])).length;
    return reply;
  }) as Executor;
  const rounds = countFullRounds(await explore(watched, program));
  return { rounds, notRun };
}

describe("library rounds", () => {
  it("gives fewer than two rounds for code that is too simple", async () => {
    const { rounds } = await check({ lang: "js", code: "function f(a) {\n  return a + 1;\n}", calls: ["f(1)", "f(2)"] });
    expect(rounds).toBeLessThan(2);
  });

  it("notices a change that was given no result", async () => {
    const lastLost = (async (request: ExecRequest) => {
      const reply = await runDirect(request);
      if (request.op === "run") (reply as Ran).outcomes[request.programs.length - 1] = null;
      return reply;
    }) as Executor;
    const { notRun } = await check({ lang: "js", code: "function f(a) {\n  return a + 1;\n}", calls: ["f(1)", "f(2)"] }, lastLost);
    expect(notRun).toBe(1);
  });

  it.each(library.map((i) => [i.id, i] as const))("%s gives two full rounds, with every change run", async (_, item) => {
    const { rounds, notRun } = await check({ lang: item.lang, code: item.code, calls: item.calls });
    expect({ enough: rounds >= 2, notRun }, `${rounds} full rounds`).toEqual({ enough: true, notRun: 0 });
  });
});
