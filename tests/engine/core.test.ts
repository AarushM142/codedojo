// The round rules in src/engine/core.ts: short, too simple, used up, refusals, a failed trace, and the messages.
import { describe, expect, it } from "vitest";
import { countFullRounds, explore, makeRound, pickQuestions, reasonText } from "../../src/engine/core";
import { Refusal, type Executor, type ExecRequest, type Program } from "../../src/engine/contract";
import { samples } from "../../src/samples";
import { direct, runDirect } from "./direct";

const yesNo: Program = {
  lang: "js", calls: ['isPalindrome("Level")', 'isPalindrome("abca")', 'isPalindrome("ab")', 'isPalindrome("noon")'],
  code: `function isPalindrome(text) {
  const clean = text.toLowerCase();
  let left = 0;
  let right = clean.length - 1;
  while (left < right) {
    if (clean[left] !== clean[right]) return false;
    left++;
    right--;
  }
  return true;
}`,
};

describe("rounds of questions (src/engine/core.ts)", () => {
  it("gives a short round when only two new questions are left", async () => {
    const pool = await explore(direct, yesNo);
    expect(pool.tried.length).toBeGreaterThanOrEqual(3);
    const a = pool.tried[0], b = pool.tried.find((e) => e.line !== a.line)!;
    expect(b).toBeDefined();
    // Everything except two changes on different lines has been asked about already.
    const asked = pool.tried.filter((e) => e !== a && e !== b).map((e) => `calls:${e.key}`);
    const r = pickQuestions(pool, asked);
    expect(r.kind).toBe("short");
    if (r.kind !== "short") return;
    expect(r.questions).toHaveLength(2);
    for (const q of r.questions) expect(asked).not.toContain(q.id);
  });

  it("gives too simple for a one-line function on its first round", async () => {
    const r = await makeRound(direct, { lang: "js", code: "const unique = (list) => [...new Set(list)];", calls: ["unique([1, 1, 2])", "unique([])"] }, []);
    expect(r).toEqual({ kind: "none", reason: "too_simple" });
  });

  it("gives used up once every question has been asked", async () => {
    const program: Program = { lang: "js", code: samples[0].code, calls: samples[0].calls };
    const asked: string[] = [];
    for (;;) {
      const r = await makeRound(direct, program, asked);
      if (r.kind !== "full") {
        expect(r).toEqual({ kind: "none", reason: "used_up" });
        break;
      }
      asked.push(...r.questions.map((q) => q.id));
    }
    expect(asked.length).toBeGreaterThanOrEqual(3);
  });

  it("counts the full rounds of a pool, and that matches the rounds the page gives", async () => {
    const program: Program = { lang: "js", code: samples[0].code, calls: samples[0].calls };
    const pool = await explore(direct, program);
    const asked: string[] = [];
    let rounds = 0;
    for (;;) {
      const r = await makeRound(direct, program, asked);
      if (r.kind !== "full") break;
      rounds++;
      asked.push(...r.questions.map((q) => q.id));
    }
    expect(countFullRounds(pool)).toBe(rounds);
  });

  it("refuses each kind of code with its own code", async () => {
    const two = ["f(1)", "f(2)"];
    const cases: [string, string[], string][] = [
      ["", two, "empty"],
      ["x".repeat(6001), two, "too_long"],
      ["function f(n) {", two, "syntax"],
      ["function f(n) { return n; }", ["f(1)"], "bad_calls"],
      ["function f(n) { return n; }", ["f(1)", "f(1)"], "bad_calls"],
      ["function f(n) { return n; }", ["f(1)", "1); alert(1"], "input"],
      ["function f(n) { return n; }", ["f(1)", "g(1)"], "unknown_name"],
      ['import x from "x";\nfunction f(n) {\n  return x(n);\n}', two, "imports"],
      ["async function f(n) {\n  return n;\n}", two, "promise"],
      ["function f(n) {\n  return n + Math.random();\n}", two, "not_repeatable"],
      ["function f(n) {\n  while (true) n++;\n}", two, "too_many_steps"],
      ["const f = (n) => (n < 2 ? n : f(n - 1) + f(n - 2));", ["f(40)", "f(41)"], "too_many_steps"],
    ];
    for (const [code, calls, expected] of cases) {
      let caught: unknown;
      try { await makeRound(direct, { lang: "js", code, calls }, []); } catch (err) { caught = err; }
      expect(caught, expected).toBeInstanceOf(Refusal);
      expect((caught as Refusal).code, expected).toBe(expected);
    }
  });

  it("still gives the questions when the trace fails, with a shorter reason", async () => {
    const broken = (async (request: ExecRequest) => {
      if (request.op === "trace") throw new Error("trace is down");
      return runDirect(request);
    }) as Executor;
    const program: Program = { lang: "js", code: samples[0].code, calls: samples[0].calls };
    const r = await makeRound(broken, program, []);
    expect(r.kind).toBe("full");
    if (r.kind !== "full") return;
    const changed = r.questions.filter((q) => q.kind !== "plain");
    expect(changed.length).toBeGreaterThan(0);
    for (const q of changed) expect(q.why).toHaveLength(1);
  });

  it("words the reason with the calls it can change, and never offers to add one when it cannot", () => {
    expect(reasonText("too_simple", { calls: 2, fixedCalls: false })).toBe("This code is too simple for three good questions. Add another call or a longer function.");
    expect(reasonText("used_up", { calls: 3, fixedCalls: false })).toContain("Add another call");
    expect(reasonText("too_simple", { calls: 2, fixedCalls: true })).not.toContain("Add another call");
    expect(reasonText("used_up", { calls: 2, fixedCalls: true })).not.toContain("Add another call");
    expect(reasonText("too_simple", { calls: 5, fixedCalls: false })).not.toContain("Add another call");
    expect(reasonText("used_up", { calls: 5, fixedCalls: false })).not.toContain("Add another call");
  });
});
