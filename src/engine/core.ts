// The question engine. Trusted: it runs outside the sandbox, and it is the same file in the browser and on the server.
// It never runs student code itself. It asks an Executor to do that, then chooses and words the questions.
import { shuffled } from "../seed";
import type { Question, SnippetLine } from "../types";
import { LIMITS, Refusal, type Edit, type Executor, type Pool, type PrepareRequest, type Program, type RoundResult, type RunRequest, type Spot, type Step, type Tried, type TraceRequest, type RebuildRound, type ReasonText, type CountFullRounds, type Explore, type MakeRound, type PickQuestions } from "./contract";
import { whyChange, whyPlain } from "./why";

export const STOPPED = "No result: it was stopped after too many steps";
const TOO_MANY = "This code takes too many steps, or never stops, for one of the example calls. Try smaller inputs.";
const RANDOM = "This code uses time or randomness, so its result is not always the same. Nothing can be predicted about it.";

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

/** One line changed: which calls give a different result? */
function askCalls(pool: Pool, e: Tried): Question {
  const { code, calls } = pool.program, { base } = pool;
  return {
    id: `calls:${e.key}`, kind: "calls", mode: "multi", snippet: snippet(code, e), prompt: "Suppose one line of your code becomes this. Which calls now give a different result?",
    options: calls.map((c, i) => ({ id: String(i), label: c })), answer: e.changed.map(String),
    evidence: calls.map((c, i) => (e.results[i] === base[i] ? `${c} still gives ${base[i]}` : `${c} gave ${base[i]}. Now: ${e.results[i]}`)),
  };
}

/** One line changed: what does this call return now? Wrong options are real results from other runs. */
function askValue(pool: Pool, e: Tried, i: number): Question {
  const { code, calls } = pool.program, { base, tried } = pool;
  const id = `value:${e.key}@${calls[i]}`, right = e.results[i];
  const others = shuffled(tried.map((t) => t.results[i]), id, (r) => r);
  return {
    id, kind: "value", mode: "single", snippet: snippet(code, e), prompt: `Suppose one line of your code becomes this. What does ${calls[i]} give now?`,
    options: single(id, right, [base[i], ...others, ...base]), answer: [right], evidence: [`Before the change, ${calls[i]} gave ${base[i]}`, `After it: ${right}`],
  };
}

/** Nothing changed: what does this call return? */
function askPlain(pool: Pool, i: number): Question {
  const { code, calls } = pool.program, { base, tried } = pool;
  const id = `plain:${calls[i]}`;
  return {
    id, kind: "plain", mode: "single", snippet: snippet(code), prompt: `This is your code as you wrote it. What does ${calls[i]} give?`,
    options: single(id, base[i], [...shuffled(tried.map((t) => t.results[i]), id, (r) => r), ...base]), answer: [base[i]], evidence: [`Your code gave: ${base[i]}`],
  };
}

/** Runs the student's code as it is and every change the pack could make, then keeps only the changes that give a different result. */
export async function exploreWanted(exec: Executor, program: Program, wanted: string[]): Promise<Pool> {
  const prepareReq: PrepareRequest = { op: "prepare", lang: program.lang, code: program.code, calls: program.calls };
  const prepared = await exec(prepareReq);
  // Changes named in a student's file come first, so they are worked out even if the clock stops the rest.
  const ordered = [...prepared.edits.filter((x) => wanted.some((w) => w.includes(x.key))), ...prepared.edits];
  const seen = new Set<string>();
  const edits = ordered.filter((e) => {
    if (seen.has(e.key)) return false;
    seen.add(e.key);
    return true;
  });
  const runReq: RunRequest = { op: "run", lang: program.lang, programs: [program.code, program.code, ...edits.map((e) => e.code)], calls: program.calls };
  const ran = await exec(runReq);
  const first = ran.outcomes[0], second = ran.outcomes[1];
  if (!first || !second) throw new Refusal("stopped", "This code was stopped before it could be checked.");
  const bad = first.find((o) => o.problem);
  if (bad?.problem) throw new Refusal(bad.problem.code, bad.problem.message);
  if (first.some((o) => o.text === STOPPED || o.late || o.steps > LIMITS.ownSteps)) throw new Refusal("too_many_steps", TOO_MANY);
  if (ran.impure || first.some((o, i) => o.text !== second[i]?.text)) throw new Refusal("not_repeatable", RANDOM);
  const base = first.map((o) => o.text);

  const tried: Tried[] = [];
  edits.forEach((e, k) => {
    const runs = ran.outcomes[k + 2];
    if (!runs || runs.some((r) => r.problem)) return;
    const results = runs.map((r) => r.text);
    const changed = results.flatMap((r, i) => (r === base[i] ? [] : [i]));
    if (changed.length) tried.push({ ...e, results, changed });
  });
  return { program, signature: prepared.signature, base, tried };
}

export const explore: Explore = (exec, program) => exploreWanted(exec, program, []);

interface Pick { q: Question; e?: Tried; i: number }
type Choice = { kind: "full"; items: Pick[] } | { kind: "short"; items: Pick[] } | { kind: "none"; reason: "too_simple" | "used_up" };

/** Three questions about this code that were not asked before, or fewer if that is all there is. Same input, same output. */
function choose(pool: Pool, asked: string[]): Choice {
  const { code, calls } = pool.program, seed = pool.signature, { base, tried } = pool;
  const yesNo = base.every((b) => b === "true" || b === "false"); // a value question would be a coin toss
  // An edit that was asked about once has had its results shown, so it is used up whatever the next question would be.
  const left = tried.filter((e) => !asked.some((id) => id.includes(e.key)));
  const edge = (e: Tried) => (/[<>]/.test(e.before) && e.before.replace(/[<>]=?/g, "") === e.after.replace(/[<>]=?/g, "") ? 1 : 0);
  const rank = (e: Tried) => (e.changed.length < calls.length ? 2 : 0) + edge(e);
  const ranked = shuffled(left, seed, (e) => e.key).sort((a, b) => rank(b) - rank(a));

  const out: Pick[] = [], lines = new Set<number>(), used = new Set<string>();
  const take = (q: Question, i: number, e?: Tried) => { out.push({ q, e, i }); if (e) { lines.add(e.line); used.add(e.key); } };
  const enough = (q: Question) => q.options.length >= 3;

  let asks = -1;
  if (!yesNo) {
    const values = ranked.flatMap((e) => e.changed.map((i) => ({ e, i, q: askValue(pool, e, i) })));
    const best = values.find((v) => v.q.options.length === 4 && v.e.results[v.i] !== STOPPED) ?? values.find((v) => enough(v.q));
    if (best) { asks = best.i; take(best.q, best.i, best.e); }
    // The reveal of a "which calls" question shows every original result, so the plain question only fits the first round.
    const plain = asked.length ? undefined : shuffled(calls.map((_, i) => i).filter((i) => i !== asks), seed, (i) => calls[i])
      .map((i) => ({ i, q: askPlain(pool, i) })).find((p) => enough(p.q));
    if (plain) take(plain.q, plain.i);
  }
  while (out.length < 3) {
    const free = ranked.filter((e) => !used.has(e.key));
    const e = free.find((x) => !lines.has(x.line)) ?? free[0];
    if (!e) break;
    take(askCalls(pool, e), e.changed[0], e);
  }
  if (!asked.length && lines.size < 2) return { kind: "none", reason: "too_simple" };
  if (out.length >= 3) return { kind: "full", items: out.slice(0, 3) };
  if (out.length === 2) return { kind: "short", items: out };
  return { kind: "none", reason: asked.length ? "used_up" : "too_simple" };
}

export const pickQuestions: PickQuestions = (pool, asked) => {
  const c = choose(pool, asked);
  if (c.kind === "none") return c;
  const qs = c.items.map((it) => it.q);
  return c.kind === "full" ? { kind: "full", questions: [qs[0], qs[1], qs[2]] } : { kind: "short", questions: [qs[0], qs[1]] };
};

/** Asks the executor for the statements each picked question ran, then adds the reason to each one. Without a trace, the questions come back with a shorter reason. */
async function explain(exec: Executor, pool: Pool, c: Choice): Promise<RoundResult> {
  if (c.kind === "none") return c;
  const { lang, code, calls } = pool.program;
  const programs = [code], at = new Map<string, number>(), spots: Spot[] = [], where: { changed?: number; call: number }[] = [];
  for (const it of c.items) {
    let changed: number | undefined;
    if (it.e) {
      if (!at.has(it.e.key)) { at.set(it.e.key, programs.length); programs.push(it.e.code); }
      changed = at.get(it.e.key);
    }
    where.push({ changed, call: it.i });
    spots.push({ program: 0, call: it.i });
    if (changed !== undefined) spots.push({ program: changed, call: it.i });
  }
  let traces: Step[][] | undefined;
  try {
    const req: TraceRequest = { op: "trace", lang, programs, calls, spots };
    traces = await exec(req);
  } catch {
    // The trace only explains the answer. The questions themselves are already chosen, so they still come back.
    traces = undefined;
  }
  const questions = c.items.map((it, n): Question => {
    const w = where[n];
    if (!it.e || w.changed === undefined) {
      const why = traces ? whyPlain(calls[it.i], traces[spotIndex(where, n)] ?? []) : [];
      return why.length ? { ...it.q, why } : it.q;
    }
    const own = traces?.[spotIndex(where, n)] ?? [], changed = traces?.[spotIndex(where, n) + 1] ?? [];
    return { ...it.q, why: traces ? whyChange(it.e, calls[it.i], own, changed) : [it.e.why] };
  });
  return c.kind === "full" ? { kind: "full", questions: [questions[0], questions[1], questions[2]] } : { kind: "short", questions: [questions[0], questions[1]] };
}

/** The first spot of the n-th picked question: each picked question has one spot for its own code and one for its change. */
function spotIndex(where: { changed?: number }[], n: number): number {
  return where.slice(0, n).reduce((sum, w) => sum + (w.changed === undefined ? 1 : 2), 0);
}

export const makeRound: MakeRound = async (exec, program, asked) => {
  const pool = await explore(exec, program);
  return explain(exec, pool, choose(pool, asked));
};

/** Works out the answers to questions named in a student's file. A question that does not fit the code gives null. */
export const rebuildRound: RebuildRound = async (exec, program, ids) => {
  const pool = await exploreWanted(exec, program, ids);
  return ids.map((id) => {
    const plain = pool.program.calls.findIndex((c) => id === `plain:${c}`);
    if (plain >= 0) return askPlain(pool, plain);
    for (const e of pool.tried) {
      if (id === `calls:${e.key}`) return askCalls(pool, e);
      const i = e.changed.find((n) => id === `value:${e.key}@${pool.program.calls[n]}`);
      if (i !== undefined) return askValue(pool, e, i);
    }
    return null;
  });
};

/** How many rounds of three new questions a pool gives. Counts to 9 at most. */
export const countFullRounds: CountFullRounds = (pool) => {
  let asked: string[] = [], n = 0;
  while (n < 9) {
    const c = choose(pool, asked);
    if (c.kind !== "full") break;
    asked = [...asked, ...c.items.map((it) => it.q.id)];
    n++;
  }
  return n;
};

/** What to say when there is no full round. Never suggests adding a call when `fixedCalls` is true or there are 5. */
export const reasonText: ReasonText = (reason, where) => {
  const addable = !where.fixedCalls && where.calls < 5;
  if (reason === "used_up") return `There are no new questions left about this code. Questions are never asked twice. ${addable ? "Add another call or change the code to get new ones." : "Change the code to get new ones."}`;
  return `This code is too simple for three good questions. ${addable ? "Add another call or a longer function." : "Make the function longer."}`;
};
