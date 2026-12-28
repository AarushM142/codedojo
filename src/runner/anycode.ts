// Questions about any plain function: run it, change one line, run it again, and see what changed.
import { hash, shuffled } from "../seed";
import type { Question, SnippetLine } from "../types";
import { compile, sameCode, signature, toJs } from "./compile";
import { lineNames, OPERATORS, SKIP, type Operator } from "./defence";

export const FILE = "code.ts";
export const LIMITS = { code: 6000, call: 200, minCalls: 2, maxCalls: 5 };
const STEPS = 200_000;
const CALL_MS = 400;
const BUDGET_MS = 8000;
export const STOPPED = "No result: it was stopped after too many steps";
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

interface Outcome { text: string; steps: number; late: boolean; problem?: string }

/** Runs one call against a fresh copy of the code. */
function evaluate(js: string, index: number, line: (name: string, text: string) => void = () => {}): Outcome {
  let steps = 0, stopped = false, late = false, problem: string | undefined, text: string;
  const end = now() + CALL_MS;
  const tick = () => {
    if (!stopped && ++steps <= STEPS && ((steps & 255) || now() < end)) return;
    if (!stopped && steps <= STEPS) late = true;
    stopped = true; // stays set, so code that catches the error is stopped again at its next step
    throw new Error("stopped");
  };
  const calls: (() => unknown)[] = [], module = { exports: {} };
  const require = () => { problem = "This code imports something. Only plain functions work here."; throw new Error(problem); };
  try {
    new Function("require", "module", "exports", "__tick", "__calls", "__line", js)(require, module, module.exports, tick, calls, line);
    if (!calls[index]) problem = "This code returns before the example calls run. Paste whole functions, not the inside of one.";
    const value = calls[index]();
    if (value instanceof Promise) problem = "This code returns a promise. Only functions that return their answer straight away work here.";
    text = show(value);
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "ReferenceError") problem = `${(err as Error).message}. Check the spelling, or paste that function too.`;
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
  const swap = (owner: any, key: string, value: any) => {
    const own = Object.getOwnPropertyDescriptor(owner, key);
    try { Object.defineProperty(owner, key, { value, configurable: true, writable: true }); } catch { return; }
    undo.push(() => (own ? Object.defineProperty(owner, key, own) : delete owner[key]));
  };
  const note = (f: any, self: any) => (...args: unknown[]) => { used = true; return f.apply(self, args); };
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

function checkInput(code: string, calls: string[]) {
  if (!code.trim()) throw new Error("Paste a function first.");
  if (code.length > LIMITS.code) throw new Error(`The code is ${code.length} characters long. The limit is ${LIMITS.code}.`);
  if (calls.length < LIMITS.minCalls || calls.length > LIMITS.maxCalls) throw new Error(`Give ${LIMITS.minCalls} to ${LIMITS.maxCalls} example calls, one on each line.`);
  if (new Set(calls).size < calls.length) throw new Error("Two of the example calls are the same.");
  compile(FILE, code, true);
  for (const c of calls) {
    if (c.length > LIMITS.call) throw new Error(`An example call is longer than ${LIMITS.call} characters.`);
    try { new Function(`return (${toJs(FILE, `(${c}\n)`).replace(/^"use strict";/, "").replace(/;\s*$/, "")}\n)`); } catch { throw new Error(`This example call is not valid: ${c.slice(0, 80)}`); }
  }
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

export interface Edit { key: string; line: number; code: string; before: string; after: string; why: string }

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

interface Tried extends Edit { results: string[]; changed: number[] }
interface Pool { base: string[]; tried: Tried[] }

/** Runs the original twice and every edit once. Only edits that change a result are kept. */
function explore(code: string, calls: string[], wanted: string[] = []): Pool {
  checkInput(code, calls);
  const js = build(code, calls);
  const run = () => calls.map((_, i) => evaluate(js, i));
  const [first, used] = watch(run);
  const second = run();
  const bad = first.find((r) => r.problem);
  if (bad) throw new Error(bad.problem);
  if (first.some((r) => r.text === STOPPED || r.late || r.steps > STEPS / 10)) throw new Error("This code takes too many steps, or never stops, for one of the example calls. Try smaller inputs.");
  if (used || first.some((r, i) => r.text !== second[i].text)) throw new Error("This code uses time or randomness, so its result is not always the same. Nothing can be predicted about it.");
  const base = first.map((r) => r.text);

  const tried: Tried[] = [], end = now() + BUDGET_MS;
  const edits = editsOf(code);
  for (const e of [...edits.filter((x) => wanted.some((w) => w.includes(x.key))), ...edits]) {
    if (now() > end) break;
    if (tried.some((t) => t.key === e.key)) continue;
    let edited: string;
    try { edited = build(e.code, calls); } catch { continue; } // does not compile
    const runs = calls.map((_, i) => evaluate(edited, i));
    if (runs.some((r) => r.late || r.problem)) continue;
    const results = runs.map((r) => r.text);
    const changed = results.flatMap((r, i) => (r === base[i] ? [] : [i]));
    if (changed.length) tried.push({ ...e, results, changed });
  }
  return { base, tried };
}

const CONTEXT = 14;
/** The whole function when it is short, otherwise the part around the change. */
function snippet(code: string, e?: Edit): SnippetLine[] {
  const rows = code.replace(/\s+$/, "").split("\n");
  const [from, to] = e && rows.length > 40 ? [Math.max(0, e.line - CONTEXT), e.line + CONTEXT + 1] : [0, rows.length];
  return rows.slice(from, to).flatMap((text, i): SnippetLine[] =>
    e && i + from === e.line ? [{ type: "del", text: e.before }, { type: "add", text: e.after }] : [{ type: "ctx", text }]);
}

const single = (id: string, right: string, others: string[]) => {
  const wrong = [...new Set(others)].filter((o) => o !== right).slice(0, 3);
  return shuffled([right, ...wrong], id, (o) => o).map((o) => ({ id: o, label: o }));
};

const PATH = 5000;
interface Step { name: string; text: string }
/** The statements one call runs, in order. */
function path(code: string, calls: string[], i: number): Step[] {
  const out: Step[] = [], rows = code.split("\n").length;
  evaluate(build(code, calls, true), i, (name, text) => { if (parseInt(name) <= rows && out.length < PATH) out.push({ name, text }); });
  return out;
}

/** Why the change matters, then the first place where the two runs went different ways. The second part comes from two runs. */
function whyOf(code: string, calls: string[], e: Tried, i: number): string[] {
  const mine = path(code, calls, i), theirs = path(e.code, calls, i);
  let at = 0;
  while (at < mine.length && mine[at].name === theirs[at]?.name) at++;
  const next = (run: Step[]) => {
    if (at >= run.length) return "had already finished";
    const t = run[at].text.replace(/[;{\s]+$/, "");
    return `ran “${t.length > 80 ? `${t.slice(0, 79)}…` : t}”`;
  };
  const parted = at < mine.length || at < theirs.length
    ? [`For ${calls[i]}, ${at === 0 ? "the two parted at once: yours" : `both versions took the same ${at === 1 ? "step" : `${at} steps`} first. Then yours`} ${next(mine)}, and the changed one ${next(theirs)}.`]
    : mine.length < PATH ? [`For ${calls[i]}, both versions ran the same statements in the same order. The difference is in the values, not in the path.`] : [];
  return [e.why, ...parted];
}

/** One line changed: which calls give a different result? */
function askCalls(code: string, calls: string[], { base }: Pool, e: Tried): Question {
  return {
    id: `calls:${e.key}`, kind: "calls", mode: "multi", snippet: snippet(code, e), prompt: "Suppose one line of your code becomes this. Which calls now give a different result?",
    options: calls.map((c, i) => ({ id: String(i), label: c })), answer: e.changed.map(String),
    evidence: calls.map((c, i) => (e.results[i] === base[i] ? `${c} still gives ${base[i]}` : `${c} gave ${base[i]}. Now: ${e.results[i]}`)),
  };
}

/** One line changed: what does this call return now? Wrong options are real results from other runs. */
function askValue(code: string, calls: string[], { base, tried }: Pool, e: Tried, i: number): Question {
  const id = `value:${e.key}@${calls[i]}`, right = e.results[i];
  const others = shuffled(tried.map((t) => t.results[i]), id, (r) => r);
  return {
    id, kind: "value", mode: "single", snippet: snippet(code, e), prompt: `Suppose one line of your code becomes this. What does ${calls[i]} give now?`,
    options: single(id, right, [base[i], ...others, ...base]), answer: [right], evidence: [`Before the change, ${calls[i]} gave ${base[i]}`, `After it: ${right}`],
  };
}

/** Nothing changed: what does this call return? */
function askPlain(code: string, calls: string[], { base, tried }: Pool, i: number): Question {
  const id = `plain:${calls[i]}`;
  return {
    id, kind: "plain", mode: "single", snippet: snippet(code), prompt: `This is your code as you wrote it. What does ${calls[i]} give?`,
    options: single(id, base[i], [...shuffled(tried.map((t) => t.results[i]), id, (r) => r), ...base]), answer: [base[i]], evidence: [`Your code gave: ${base[i]}`],
  };
}

const TOO_SIMPLE = "This code is too simple for three good questions. Add another call or a longer function.";

/** Three questions about this code that were not asked before. */
export function anyRound(code: string, calls: string[], asked: string[]): Question[] {
  const pool = explore(code, calls), seed = signature(FILE, code);
  const yesNo = pool.base.every((b) => b === "true" || b === "false"); // a value question would be a coin toss
  // An edit that was asked about once has had its results shown, so it is used up whatever the next question would be.
  const left = pool.tried.filter((e) => !asked.some((id) => id.includes(e.key)));
  const edge = (e: Tried) => (/[<>]/.test(e.before) && e.before.replace(/[<>]=?/g, "") === e.after.replace(/[<>]=?/g, "") ? 1 : 0);
  const ranked = shuffled(left, seed, (e) => e.key).sort((a, b) => rank(b) - rank(a));
  function rank(e: Tried) { return (e.changed.length < calls.length ? 2 : 0) + edge(e); }

  const out: Question[] = [], lines = new Set<number>(), used = new Set<string>();
  const take = (q: Question, e?: Tried) => { out.push(q); if (e) { lines.add(e.line); used.add(e.key); } };
  const enough = (q: Question) => q.options.length >= 3;

  let asks = -1;
  if (!yesNo) {
    const values = ranked.flatMap((e) => e.changed.map((i) => ({ e, i, q: askValue(code, calls, pool, e, i) })));
    const best = values.find((v) => v.q.options.length === 4 && v.e.results[v.i] !== STOPPED) ?? values.find((v) => enough(v.q));
    if (best) { asks = best.i; take({ ...best.q, why: whyOf(code, calls, best.e, best.i) }, best.e); }
    // The reveal of a "which calls" question shows every original result, so the plain question only fits the first round.
    const plain = asked.length ? undefined : shuffled(calls.map((_, i) => i).filter((i) => i !== asks), seed, (i) => calls[i])
      .map((i) => askPlain(code, calls, pool, i)).find(enough);
    if (plain) take(plain);
  }
  while (out.length < 3) {
    const free = ranked.filter((e) => !used.has(e.key));
    const e = free.find((x) => !lines.has(x.line)) ?? free[0];
    if (!e) break;
    take({ ...askCalls(code, calls, pool, e), why: whyOf(code, calls, e, e.changed[0]) }, e);
  }
  if (out.length < 3 || (!asked.length && lines.size < 2)) {
    throw new Error(asked.length ? "There are no new questions left about this code. Questions are never asked twice. Add another call or change the code to get new ones." : TOO_SIMPLE);
  }
  return out;
}

/** Works out the answers to questions named in a student's file. A question that does not fit the code gives null. */
export function anyRebuild(code: string, calls: string[], ids: string[]): (Question | null)[] {
  const pool = explore(code, calls, ids);
  return ids.map((id) => {
    const plain = calls.findIndex((c) => id === `plain:${c}`);
    if (plain >= 0) return askPlain(code, calls, pool, plain);
    for (const e of pool.tried) {
      if (id === `calls:${e.key}`) return askCalls(code, calls, pool, e);
      const i = e.changed.find((n) => id === `value:${e.key}@${calls[n]}`);
      if (i !== undefined) return askValue(code, calls, pool, e, i);
    }
    return null;
  });
}
