// The JavaScript and TypeScript pack. It runs inside the sandbox, next to the student's code, and it is the only part that runs that code.
import { hash } from "../../seed";
import { compile, sameCode, signature, toJs } from "../../runner/compile";
import { lineNames, OPERATORS, SKIP, type Operator } from "../../runner/defence";
import { LIMITS, Refusal, type Edit, type LangPack, type Outcome, type Prepared, type Ran, type Spot, type Step } from "../contract";
import { STOPPED } from "../core";

const FILE = "code.ts";
const now = performance.now.bind(performance);

/** Long results are cut, with a number that still tells two different ones apart. */
const short = (text: string) => (text.length > 200 ? `${text.slice(0, 160)}… (${text.length} characters, #${hash(text)})` : text);

/** Writes a value so that NaN, undefined, -0, Map, Set and text that looks like a number all stay different. */
export function show(v: unknown, seen: unknown[] = []): string {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "bigint") return `${v}n`;
  if (typeof v === "function") return `[function ${v.name || "without a name"}]`;
  if (typeof v !== "object" || v === null) return Object.is(v, -0) ? "-0" : String(v);
  if (seen.includes(v)) return "[circular]";
  const inner = (x: unknown) => show(x, [...seen, v]);
  if (Array.isArray(v)) return `[${Array.from({ length: v.length }, (_, i) => (i in v ? inner(v[i]) : "empty")).join(", ")}]`;
  if (v instanceof Map) return `Map { ${[...v].map(([k, x]) => `${inner(k)} => ${inner(x)}`).join(", ")} }`;
  if (v instanceof Set) return `Set { ${[...v].map(inner).join(", ")} }`;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "Invalid Date" : `Date ${v.toISOString()}`;
  if (v instanceof RegExp) return String(v);
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  const name = Object.getPrototypeOf(v)?.constructor?.name;
  const body = Object.entries(v).map(([k, x]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${inner(x)}`).join(", ");
  return `${name && name !== "Object" ? `${name} ` : ""}{${body ? ` ${body} ` : ""}}`;
}

/** Runs one call against a fresh copy of the code. */
function evaluate(js: string, index: number, line: (name: string, text: string) => void = () => {}): Outcome {
  let steps = 0, stopped = false, late = false, problem: Outcome["problem"], text: string;
  const end = now() + LIMITS.callMs;
  const tick = () => {
    if (!stopped && ++steps <= LIMITS.steps && ((steps & 255) || now() < end)) return;
    if (!stopped && steps <= LIMITS.steps) late = true;
    stopped = true; // stays set, so code that catches the error is stopped again at its next step
    throw new Error("stopped");
  };
  const calls: (() => unknown)[] = [], module = { exports: {} };
  const require = () => { problem = { code: "imports", message: "This code imports something. Only plain functions work here." }; throw new Error(problem.message); };
  try {
    new Function("require", "module", "exports", "__tick", "__calls", "__line", js)(require, module, module.exports, tick, calls, line);
    if (!calls[index]) problem = { code: "not_a_function", message: "This code returns before the example calls run. Paste whole functions, not the inside of one." };
    const value = calls[index]();
    if (value instanceof Promise) problem = { code: "promise", message: "This code returns a promise. Only functions that return their answer straight away work here." };
    text = show(value);
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "ReferenceError") problem = { code: "unknown_name", message: `${(err as Error).message}. Check the spelling, or paste that function too.` };
    // Browsers word their own errors differently, so only the kind is shown for those.
    text = /call stack|recursion/i.test(String((err as Error)?.message)) ? STOPPED
      : /^(Type|Reference|Range|Syntax)Error$/.test(name) ? `Throws a ${name}` : err instanceof Error ? `Throws ${name}: ${err.message}` : `Throws ${show(err)}`;
  }
  return { text: stopped ? STOPPED : short(text), steps, late, problem };
}

/** Runs something and reports whether it asked for the time or for a random number. */
function watch<T>(run: () => T): [T, boolean] {
  let used = false;
  const undo: (() => void)[] = [];
  const swap = (owner: object, key: string, value: unknown) => {
    const own = Object.getOwnPropertyDescriptor(owner, key);
    try { Object.defineProperty(owner, key, { value, configurable: true, writable: true }); } catch { return; }
    undo.push(() => (own ? Object.defineProperty(owner, key, own) : Reflect.deleteProperty(owner, key)));
  };
  const note = <F extends (...args: never[]) => unknown>(f: F, self: object) => (...args: Parameters<F>): unknown => { used = true; return Reflect.apply(f, self, args); };
  swap(Math, "random", note(Math.random, Math));
  swap(performance, "now", note(performance.now, performance));
  if (globalThis.crypto) for (const k of ["getRandomValues", "randomUUID"] as const) swap(crypto, k, note(crypto[k], crypto));
  swap(globalThis, "Date", new Proxy(Date, {
    construct(t, args, self) { if (!args.length) used = true; return Reflect.construct(t, args, self); },
    apply(t, self, args) { used = true; return Reflect.apply(t, self, args as []); },
    get(t, k) { if (k === "now") used = true; return Reflect.get(t, k); },
  }));
  try { return [run(), used]; } finally { undo.forEach((f) => f()); }
}

/** The code with its example calls attached. Each call must be one expression. */
function build(code: string, calls: string[], lines = false): string {
  return compile(FILE, `${code}\n;${calls.map((c) => `__calls.push(() => (${c}\n));`).join("\n")}`, true, lines);
}

/** More one-line changes, for the kind of code people write in labs. Each keeps the character before it as $1. */
const MORE: Operator[] = [
  [/([^<=])<(?![<=/])/, "$1<=", "< is false when both sides are equal. <= is true then. The two differ only when the sides are equal."],
  [/<=/, "<", "<= is true when both sides are equal. < is false then. The two differ only when the sides are equal."],
  [/([^=>-])>(?![>=])/, "$1>=", "> is false when both sides are equal. >= is true then. The two differ only when the sides are equal."],
  [/([^>])>=/, "$1>", ">= is true when both sides are equal. > is false then. The two differ only when the sides are equal."],
  [/([^+])\+(?![+=])/, "$1-", "The plus is now a minus. A minus turns text into NaN unless the text is a number."],
  [/([^-])-(?![-=>])/, "$1+", "The minus is now a plus."],
  [/([^*/])\*(?![*=/])/, "$1+", "This multiplies in your version and adds in the changed one."],
  [/([^/*<])\/(?![/*=>])/, "$1*", "This divides in your version and multiplies in the changed one."],
  [/\+=/, "-=", "+= adds to what is there. -= takes away from it. Taking away from text gives NaN unless the text is a number."],
  [/\+\+/, " += 2", "This goes up by one in your version and by two in the changed one."],
  [/--/, " -= 2", "This goes down by one in your version and by two in the changed one."],
  [/- 1\b/, "- 2", "This takes away 2 instead of 1."],
  [/([^=!<>+*/-]=\s*)0\b(?!\.)/, "$11", "This is set to 0 in your version and to 1 in the changed one."],
  [/===(\s*)0\b/, "===$11", "Your version compares with 0. The changed one compares with 1."],
  [/\btrue\b/, "false", "This value is turned around."], [/\bfalse\b/, "true", "This value is turned around."],
  [/Math\.floor/, "Math.ceil", "Math.floor rounds down and Math.ceil rounds up. They differ only when the number is not whole."],
  [/\.push\(/, ".unshift(", "push adds at the end of a list. unshift adds at the front."],
  [/\.slice\(1\b/, ".slice(0", "slice(1) leaves out the first item. slice(0) keeps it."],
  [/^(\s*)(?:break|continue);\s*$/, "$1// (line removed)", "This line jumped ahead. Without it, the code carries on from here."],
];
const ALL = [...OPERATORS, ...MORE];

/** Text and comments keep their length but lose their content, so an edit never lands inside them. */
const mask = (row: string) => row.replace(/(["'`])(?:\\.|(?!\1).)*\1|\/\/.*$/g, (s) => "\u0001".repeat(s.length));

export function editsOf(code: string): Edit[] {
  const rows = code.split("\n"), names = lineNames(rows), out: Edit[] = [], seen = new Set<string>();
  rows.forEach((row, i) => {
    if (SKIP.test(row)) return;
    ALL.forEach(([find, put, why], op) => {
      let nth = 0;
      for (const m of mask(row).matchAll(new RegExp(find, "g"))) {
        const part = row.slice(m.index, m.index + m[0].length);
        const after = row.slice(0, m.index) + part.replace(find, put) + row.slice(m.index + m[0].length);
        const next = [...rows.slice(0, i), after, ...rows.slice(i + 1)].join("\n");
        nth++;
        if (after === row || seen.has(next) || sameCode(FILE, next, code)) continue;
        seen.add(next);
        out.push({ key: `${names[i]}:${op}.${nth}`, line: i, code: next, before: row, after, why });
      }
    });
  });
  return out;
}

/** Checks the code and the calls. Throws Refusal with the reason. Does not run the student's code. */
async function prepare(code: string, calls: string[]): Promise<Prepared> {
  if (!code.trim()) throw new Refusal("empty", "Paste a function first.");
  if (code.length > LIMITS.code) throw new Refusal("too_long", `The code is ${code.length} characters long. The limit is ${LIMITS.code}.`);
  if (calls.length < LIMITS.minCalls || calls.length > LIMITS.maxCalls) throw new Refusal("bad_calls", `Give ${LIMITS.minCalls} to ${LIMITS.maxCalls} example calls, one on each line.`);
  if (new Set(calls).size < calls.length) throw new Refusal("bad_calls", "Two of the example calls are the same.");
  try { compile(FILE, code, true); } catch (err) { throw new Refusal("syntax", (err as Error).message); }
  for (const c of calls) {
    if (c.length > LIMITS.call) throw new Refusal("input", `An example call is longer than ${LIMITS.call} characters.`);
    try { new Function(`return (${toJs(FILE, `(${c}\n)`).replace(/^"use strict";/, "").replace(/;\s*$/, "")}\n)`); } catch { throw new Refusal("input", `This example call is not valid: ${c.slice(0, 80)}`); }
  }
  return { signature: signature(FILE, code), edits: editsOf(code) };
}

/** Runs one program with every call, each from a clean start. */
function runAll(js: string, calls: string[]): Outcome[] {
  return calls.map((_, i) => evaluate(js, i));
}

/** Runs the student's code twice, then each change once, until the round's steps or time run out. A change that is not reached gives null. */
async function run(programs: string[], calls: string[]): Promise<Ran> {
  const started = now();
  let roundSteps = 0, impure = false;
  const outcomes = programs.map((code, p): Outcome[] | null => {
    let js: string;
    try { js = build(code, calls); } catch { return null; } // does not compile
    if (p < 2) {
      if (p === 0) {
        const [runs, used] = watch(() => runAll(js, calls));
        impure = used;
        return runs;
      }
      return runAll(js, calls);
    }
    if (now() - started > LIMITS.runMs || roundSteps > LIMITS.roundSteps) return null;
    const runs: Outcome[] = [];
    for (let i = 0; i < calls.length; i++) {
      const r = evaluate(js, i);
      roundSteps += r.steps;
      if (r.late) return null;
      runs.push(r);
    }
    return runs;
  });
  return { outcomes, impure };
}

/** The statements one call runs, in order, for each spot. Lines are named as the code had them, so a change keeps the same names. */
async function trace(programs: string[], calls: string[], spots: Spot[]): Promise<Step[][]> {
  return spots.map(({ program, call }) => {
    const code = programs[program], rows = code.split("\n").length, out: Step[] = [];
    evaluate(build(code, calls, true), call, (name, text) => { if (parseInt(name) <= rows && out.length < LIMITS.path) out.push({ name, text }); });
    return out;
  });
}

export const jsPack: LangPack = { lang: "js", prepare, run, trace };
