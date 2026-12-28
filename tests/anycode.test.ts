import { describe, expect, it } from "vitest";
import { anyRebuild, anyRound, editsOf, show } from "../src/runner/anycode";
import { guard } from "../src/runner/compile";
import { samples } from "../src/samples";
import type { Question } from "../src/types";

const lab: Record<string, { code: string; calls: string[] }> = {
  isPalindrome: { code: `function isPalindrome(text) {
  const clean = text.toLowerCase();
  let left = 0;
  let right = clean.length - 1;
  while (left < right) {
    if (clean[left] !== clean[right]) return false;
    left++;
    right--;
  }
  return true;
}`, calls: ['isPalindrome("Level")', 'isPalindrome("abca")', 'isPalindrome("ab")', 'isPalindrome("noon")'] },
  binarySearch: samples[0],
  bubbleSort: samples[1],
  grade: samples[2],
  wordCount: { code: `export function wordCount(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const word of text.toLowerCase().split(" ")) {
    if (word === "") continue;
    counts[word] = (counts[word] || 0) + 1;
  }
  return counts;
}`, calls: ['wordCount("the cat and the hat")', 'wordCount("a  a")', 'wordCount("")'] },
};
const otherSearch = `function binarySearch(list, target) {
  let start = 0, end = list.length;
  while (start < end) {
    const middle = (start + end) >> 1;
    if (list[middle] < target) start = middle + 1;
    else end = middle;
  }
  return list[start] === target ? start : -1;
}`;

/** Applies the shown change to the code and runs it with nothing from the engine except the loop guard. */
function rerun(code: string, q: Question, call: string): string {
  const plain = (types: string[]) => q.snippet.filter((l) => types.includes(l.type)).map((l) => l.text).join("\n");
  expect(code).toContain(plain(["ctx", "del"]));
  const changed = code.replace(plain(["ctx", "del"]), () => plain(["ctx", "add"]))
    .replace("export ", "").replace(/: Record<string, number>|: string/g, "");
  let n = 0;
  try { return show(new Function("__tick", `${guard(changed)}\nreturn (${call});`)(() => { if (++n > 300_000) throw new Error("endless"); })); }
  catch (e) { return (e as Error).message === "endless" || /call stack/.test((e as Error).message) ? "No result: it was stopped after too many steps" : `Throws a ${(e as Error).name}`; }
}

function check(code: string, calls: string[], qs: Question[]) {
  for (const q of qs) {
    for (const a of q.answer) expect(q.options.map((o) => o.id)).toContain(a);
    expect(new Set(q.options.map((o) => o.label)).size).toBe(q.options.length);
    if (q.kind === "calls") {
      const before = calls.map((c) => rerun(code, { ...q, snippet: [] }, c));
      expect(q.answer).toEqual(calls.flatMap((c, i) => (rerun(code, q, c) === before[i] ? [] : [String(i)])));
    } else {
      expect(q.options.length).toBeGreaterThanOrEqual(3);
      const call = calls.find((c) => q.id.endsWith(q.kind === "plain" ? `:${c}` : `@${c}`))!;
      expect(q.answer).toEqual([rerun(code, q, call)]);
    }
  }
}

describe("defend any function", () => {
  for (const [name, { code, calls }] of Object.entries(lab)) {
    it(`${name}: three questions on at least two lines, with answers that match a separate run`, () => {
      const asked: string[] = [];
      let rounds = 0;
      for (;;) {
        let qs: Question[];
        try { qs = anyRound(code, calls, asked); } catch (e) { expect((e as Error).message).toContain("no new questions left"); break; }
        rounds++;
        expect(qs).toHaveLength(3);
        for (const q of qs) expect(asked).not.toContain(q.id);
        if (rounds === 1) expect(new Set(qs.flatMap((q) => q.snippet.filter((l) => l.type === "del").map((l) => l.text))).size).toBeGreaterThanOrEqual(2);
        check(code, calls, qs);
        expect(anyRebuild(code, calls, qs.map((q) => q.id)).map((q) => q?.answer)).toEqual(qs.map((q) => q.answer));
        asked.push(...qs.map((q) => q.id));
      }
      expect(rounds).toBeGreaterThanOrEqual(1);
      if (process.env.SHOW) console.log(name, rounds, asked);
    });
  }
  it("a yes-or-no function is only asked which calls change", () => {
    expect(anyRound(lab.isPalindrome.code, lab.isPalindrome.calls, []).map((q) => q.kind)).toEqual(["calls", "calls", "calls"]);
  });
  it("two correct versions of binarySearch get different questions", () => {
    const { calls } = samples[0], a = anyRound(samples[0].code, calls, []), b = anyRound(otherSearch, calls, []);
    check(otherSearch, calls, b);
    const lines = (qs: Question[]) => qs.flatMap((q) => q.snippet.filter((l) => l.type === "add").map((l) => l.text));
    expect(lines(a).filter((l) => lines(b).includes(l))).toEqual([]);
  });
  it("one-line functions are refused politely", () => {
    expect(() => anyRound("const unique = (list) => [...new Set(list)];", ["unique([1, 1, 2])", "unique([])"], [])).toThrow(/too simple/);
    expect(() => anyRound("const sumBy = (list, key) => list.reduce((sum, x) => sum + x[key], 0);", ['sumBy([{ a: 1 }, { a: 2 }], "a")', 'sumBy([], "a")'], [])).toThrow(/too simple/);
  });
  it("refuses what it cannot predict", () => {
    const two = ["f(1)", "f(2)"];
    expect(() => anyRound("function f(n) {\n  return n + Math.random();\n}", two, [])).toThrow(/time or randomness/);
    expect(() => anyRound("function f(n) {\n  return new Date().getFullYear() + n;\n}", two, [])).toThrow(/time or randomness/);
    expect(() => anyRound("function f(n) {\n  while (true) n++;\n}", two, [])).toThrow(/too many steps/);
    expect(() => anyRound("function f(n) {\n  for (;;) { try { while (true) n++; } catch {} }\n}", two, [])).toThrow(/too many steps/);
    expect(() => anyRound("function f(n) {\n  return f(n + 1);\n}", two, [])).toThrow(/too many steps/);
    expect(() => anyRound("const f = (n) => (n < 2 ? n : f(n - 1) + f(n - 2));", ["f(40)", "f(41)"], [])).toThrow(/too many steps/);
    expect(() => anyRound("function f(n) {", two, [])).toThrow(/code\.ts/);
    expect(() => anyRound("async function f(n) {\n  return n;\n}", two, [])).toThrow(/promise/);
    expect(() => anyRound('import x from "x";\nfunction f(n) {\n  return x(n);\n}', two, [])).toThrow(/imports/);
    expect(() => anyRound("function f(n) { return n; }", ["f(1)", "g(1)"], [])).toThrow(/g is not defined/);
    expect(() => anyRound("function f(n) { return n; }", ["f(1)", "1); alert(1"], [])).toThrow(/not valid/);
    expect(() => anyRound("function f(n) { return n; }", ["f(1)"], [])).toThrow(/2 to 5/);
    expect(() => anyRound("x".repeat(6001), two, [])).toThrow(/limit is 6000/);
  });
  it("leaves the clock and random numbers as they were", () => {
    const before = [Math.random, Date, performance.now];
    anyRound(samples[0].code, samples[0].calls, []);
    expect([Math.random, Date, performance.now]).toEqual(before);
    expect(Object.hasOwn(performance, "now")).toBe(false);
  });
  it("writes different values differently", () => {
    const loop: any = {}; loop.self = loop;
    const values = [NaN, undefined, null, 0, -0, "0", "NaN", 1n, [], [undefined], [null], new Array(1), {}, new Map([["a", 1]]), new Set([1]), new Set(["1"]), { a: undefined }, { a: null }, loop, true, "true", new Error("x"), class A {}, Symbol("s"), new Date(0), /a/g];
    expect(new Set(values.map((v) => show(v))).size).toBe(values.length);
  });
  it("never edits text or comments, and ignores spacing", () => {
    expect(editsOf('// a < b\nconst f = () => "a < b"; // c < d')).toEqual([]);
  });
});

it("the guard keeps nested unbraced loops and arrow functions working", () => {
  let n = 0;
  const run = (js: string) => new Function("__tick", guard(js, true))(() => n++);
  expect(run("const f = x => y => ({ v: x + y }); let s = 0; for (const a of [1, 2]) for (const b of [3, 4]) s += f(a)(b).v\nreturn s")).toBe(20);
  expect(n).toBeGreaterThan(10);
});
