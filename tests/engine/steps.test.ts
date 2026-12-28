// AC-0.7: runs are limited by counted steps, so slow and fast computers ask the same questions.
// The slow run waits 5 microseconds at every loop step inside the student's code. The wait is added by a test-only
// wrapper around compile(); the pack and the engine are the real ones.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { makeRound } from "../../src/engine/core";
import type { Program } from "../../src/engine/contract";
import type { Question } from "../../src/types";
import { direct } from "./direct";

vi.mock("../../src/runner/compile", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/runner/compile")>();
  return {
    ...real,
    compile: (name: string, source: string, functions = false, lines = false) =>
      real.compile(name, source, functions, lines).replaceAll("__tick();", "__tick();__spin();"),
  };
});

let slow = false;
// Nanoseconds per step. About ten times slower on this computer. The 5 microseconds in the plan made it about 100 times slower, past the 6 second limit.
const WAIT = 700n;
const busy = () => { const t = process.hrtime.bigint(); while (process.hrtime.bigint() - t < WAIT) { /* wait */ } };
// The hook is read by the student code, which is not typed, so it is set on the global object without a type.
(globalThis as any).__spin = () => { if (slow) busy(); };

interface RecordedRound { questions?: Question[] }
interface RecordedFunction { name: string; code: string; calls: string[]; rounds: RecordedRound[] }
const recorded = JSON.parse(readFileSync("tests/engine/recorded.json", "utf8")) as RecordedFunction[];

/** Three rounds of questions for one function, each round asked with the answers of the rounds before. A refusal is part of the result. */
async function rounds(program: Program): Promise<{ rounds: Question[][]; refused?: string }> {
  const asked: string[] = [], out: Question[][] = [];
  for (let n = 0; n < 3; n++) {
    let r;
    try { r = await makeRound(direct, program, asked); } catch (err) { return { rounds: out, refused: (err as Error).message }; }
    if (r.kind !== "full") break;
    out.push(r.questions);
    asked.push(...r.questions.map((q) => q.id));
  }
  return { rounds: out };
}

describe("runs are limited by steps, not by the clock (AC-0.7)", () => {
  it("the wait makes the same code about ten times slower, and the questions do not change", async () => {
    let normalMs = 0, slowMs = 0, checked = 0;
    for (const fn of recorded) {
      const program: Program = { lang: "js", code: fn.code, calls: fn.calls };
      slow = false;
      const t0 = performance.now();
      const normal = await rounds(program);
      normalMs += performance.now() - t0;
      slow = true;
      const t1 = performance.now();
      const slowed = await rounds(program);
      slowMs += performance.now() - t1;
      slow = false;
      expect(slowed, fn.name).toEqual(normal);
      expect(normal.rounds.map((r) => r.map((q) => q.id)), fn.name).toEqual(fn.rounds.filter((r) => r.questions).map((r) => r.questions!.map((q) => q.id)));
      if (normal.rounds.length) checked++;
    }
    expect(checked).toBeGreaterThan(10);
    // Proof that the wait ran, and that it is about ten times slower: the slow pass took between 5 and 20 times as long.
    expect(slowMs).toBeGreaterThan(normalMs * 5);
    expect(slowMs).toBeLessThan(normalMs * 20);
  }, 600000);
});
