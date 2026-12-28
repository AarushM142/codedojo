import { describe, expect, it } from "vitest";
import { makeRound } from "../src/engine/core";
import { guard } from "../src/runner/compile";
import { whyChange, whyPlain } from "../src/engine/why";
import { jsPack } from "../src/engine/js/pack";
import { samples } from "../src/samples";
import type { Question } from "../src/types";
import { direct } from "./engine/direct";

/** The three questions for one function, asked fresh. */
async function questionsOf(code: string, calls: string[]): Promise<Question[]> {
  const r = await makeRound(direct, { lang: "js", code, calls }, []);
  if (r.kind !== "full") throw new Error(`expected three questions, got ${r.kind}`);
  return r.questions;
}

const lines = (code: string, call: string) => {
  const out: string[] = [];
  const value = new Function("__tick", "__line", `${guard(code, true, true)}\nreturn (${call});`)(() => {}, (n: string) => out.push(n));
  return { out, value };
};

describe("the reason after an answer", () => {
  it("binary search: names the boundary and the line where the two runs parted", async () => {
    const q = (await questionsOf(samples[0].code, samples[0].calls)).find((x) => x.kind === "value")!;
    expect(q.snippet.find((l) => l.type === "add")!.text).toContain("low < high");
    expect(q.why).toEqual([
      "<= is true when both sides are equal. < is false then. The two differ only when the sides are equal.",
      "Running your code for binarySearch([2, 5, 8, 12, 16], 16), both versions ran the same statements at first. Then yours ran one that begins “const mid = Math.floor((low + high) / 2)”, and the changed one ran one that begins “return -1”.",
    ]);
  });
  it("every question in the samples has a reason", async () => {
    for (const s of samples) for (const q of await questionsOf(s.code, s.calls)) {
      expect(q.why, q.kind).toHaveLength(2);
      expect(q.why!.join(" ")).not.toMatch(/undefined|__/);
    }
  });
  it("unchanged code: says where the call ended, with no statement count", () => {
    const step = (text: string) => ({ name: "1.1", text });
    expect(whyPlain("f(1)", [step("const a = n;"), step("return a;")])).toEqual([
      "Nothing was changed for this question. The answer is what your own code did when it was run.",
      "For f(1), the last statement it started begins “return a”.",
    ]);
    expect(whyPlain("f(1)", Array.from({ length: 5000 }, () => step("n++;")))[1]).toBe("Running your code for f(1) took too many statements to follow to the end.");
    expect(whyPlain("f(1)", [step("n++")])[1]).toBe("For f(1), the last statement it started begins “n++”.");
    expect(whyPlain("f(1)", [])).toEqual([]);
  });
  it.each([
    ["an exported function", "export function double(n) {\n  return n * 2;\n}", "double(3)", "return n * 2"],
    ["an arrow function", "const double = (n) => n * 2;", "double(3)", "n * 2"],
    ["a returned object", "function box(n) {\n  return {\n    n,\n  };\n}", "box(1)", "return {"],
    ["a returned list", "function box(n) {\n  return [\n    n,\n  ];\n}", "box(1)", "return ["],
    ["an object built over lines", "function box(n) {\n  const x = {\n    n,\n  };\n}", "box(1)", "const x = {"],
    ["a chain split over lines", "function cut(text) {\n  return text\n    .slice(1);\n}", 'cut("ab")', "return text"],
    ["a ternary split over lines", "function sign(n) {\n  return n > 0\n    ? 1\n    : -1;\n}", "sign(2)", "return n > 0"],
  ])("unchanged code, %s: quotes the last statement of the run", async (_, code, call, last) => {
    const [own] = await jsPack.trace([code], [call], [{ program: 0, call: 0 }]);
    expect(whyPlain(call, own)[1]).toBe(`For ${call}, the last statement it started begins “${last}”.`);
  });
  it("unchanged code after a long setup loop: does not blame the call", async () => {
    const code = "let t = 0;\nfor (let i = 0; i < 6000; i++) t += i;\nfunction near(n) {\n  return n;\n}";
    const [own] = await jsPack.trace([code], ["near(5)"], [{ program: 0, call: 0 }]);
    expect(whyPlain("near(5)", own)[1]).toBe("Running your code for near(5) took too many statements to follow to the end.");
  });
  it("binary search: the unchanged-code question is explained from its own run", async () => {
    const q = (await questionsOf(samples[0].code, samples[0].calls)).find((x) => x.kind === "plain")!;
    const call = q.id.slice("plain:".length);
    expect(q.why![1].startsWith(`For ${call}, the last statement it started begins “return `)).toBe(true);
  });
  const parted = async (code: string, from: string, to: string, call: string) => {
    const [own, changed] = await jsPack.trace([code, code.replace(from, to)], [call], [{ program: 0, call: 0 }, { program: 1, call: 0 }]);
    return whyChange({ why: "W" } as Parameters<typeof whyChange>[0], call, own, changed);
  };
  it.each([
    ["a function", "function inc(n) {"],
    ["an exported function", "export function inc(n) {"],
    ["an arrow function", "const inc = (n) => {"],
  ])("changed line, %s: the same reason, with no step count", async (_, head) => {
    const code = `${head}\n  let t = n;\n  if (t < 3) t = t + 1;\n  return t;\n}`;
    expect(await parted(code, "t < 3", "t <= 3", "inc(3)")).toEqual([
      "W",
      "Running your code for inc(3), both versions ran the same statements at first. Then yours ran one that begins “return t”, and the changed one ran one that begins “t = t + 1”.",
    ]);
  });
  it("changed line, a returned object: quoted as the start of a statement, not as a bare return", async () => {
    const code = "function box(n) {\n  if (n > 0) return {\n    n,\n  };\n  return null;\n}";
    expect((await parted(code, "n > 0", "n >= 0", "box(0)"))[1]).toBe(
      "Running your code for box(0), both versions ran the same statements at first. Then yours ran one that begins “return null”, and the changed one ran one that begins “return {”.",
    );
  });
  it("changed line, parted at the first statement", () => {
    const step = (name: string, text: string) => ({ name, text });
    expect(whyChange({ why: "W" } as Parameters<typeof whyChange>[0], "f(1)", [step("1.1", "a();")], [step("2.1", "b();")])[1]).toBe(
      "Running your code for f(1), the two versions parted at once. Yours ran one that begins “a()”, and the changed one ran one that begins “b()”.",
    );
  });
  it("sees two runs part inside one line", () => {
    const code = "function f(a, b) {\n  const n = a * 2;\n  if (n < b) return n; else return b;\n}";
    expect(lines(code, "f(1, 5)").out).toEqual(["2.1", "3.1", "3.2"]);
    expect(lines(code, "f(2, 3)").out).toEqual(["2.1", "3.1", "3.3"]);
  });
  it("records lines without changing what the code does", () => {
    const code = `const twice = (x) => x * 2;
function f(n) {
  "use strict";
  let out = 0;
  for (let i = 0; i < n; i++) out += twice(i);
  if (out > 5) return "big"; else if (out > 1) return "mid";
  switch (n) { case 0: return "none"; default: out++; }
  outer: while (true) { do break outer; while (true) }
  return out;
}`;
    expect(lines(code, "f(4)").value).toBe("big");
    expect(lines(code, "f(2)")).toEqual({ value: "mid", out: ["1.1", "4.1", "5.1", "5.2", "1.2", "5.2", "1.2", "6.1", "6.3", "6.4"] });
    expect(lines(code, "f(0)").value).toBe("none");
    expect(lines(code, "f(1)").value).toBe(1);
  });
});
