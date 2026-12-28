import type { Question } from "../types";

/** "js" covers JavaScript and TypeScript. */
export type Lang = "js" | "python";

export const LIMITS = {
  code: 6000, call: 200, minCalls: 2, maxCalls: 5,
  /** One changed program, one call. At this count it is stopped, and "it never stops" is a result like any other. */
  steps: 200_000,
  /** The student's own code, one call. Above this it is refused as too slow. */
  ownSteps: 50_000,
  /** All changed programs of one round together. Later changes are not tried. */
  roundSteps: 20_000_000,
  /** Safety stops by the clock. A changed program they end is never used in a question. */
  callMs: 2000, runMs: 6000,
  /** Statements kept when a run is traced. */
  path: 5000,
} as const;

export type RefusalCode =
  | "empty" | "too_long" | "bad_calls" | "syntax" | "imports" | "promise" | "unknown_name" | "not_a_function"
  | "input" | "too_many_steps" | "not_repeatable" | "stopped" | "language_off";
/** The code or the calls cannot be used. `message` is plain English and can be shown as it is. */
export class Refusal extends Error {
  constructor(readonly code: RefusalCode, message: string) { super(message); this.name = "Refusal"; }
}

/** One possible one-line change. `code` is the whole program with the change made. */
export interface Edit {
  /** The same for the same code. Questions are never repeated because this is remembered. */
  key: string;
  line: number; code: string; before: string; after: string;
  /** One plain sentence on why the change matters. */
  why: string;
}
export interface Outcome {
  /** The result as the language writes it. */
  text: string;
  steps: number;
  /** Ended by the clock, so it depends on the computer and must not be used. */
  late: boolean;
  problem?: { code: RefusalCode; message: string };
}
/** One statement that ran. */
export interface Step { name: string; text: string }

export interface Prepared { signature: string; edits: Edit[] }
export interface Ran {
  /** outcomes[program][call]. null for a program that did not compile, was ended by the clock, or was not reached. */
  outcomes: (Outcome[] | null)[];
  /** The first program asked for the time or a random number. */
  impure: boolean;
}
export interface Spot { program: number; call: number }

export type PrepareRequest = { op: "prepare"; lang: Lang; code: string; calls: string[] };
export type RunRequest = { op: "run"; lang: Lang; programs: string[]; calls: string[] };
export type TraceRequest = { op: "trace"; lang: Lang; programs: string[]; calls: string[]; spots: Spot[] };
export type ExecRequest = PrepareRequest | RunRequest | TraceRequest;

/** Lives inside the sandbox, next to the student's code. Throws Refusal. */
export interface LangPack {
  lang: Lang;
  /** Checks the code and the calls and lists the changes. Does not run the student's code. */
  prepare(code: string, calls: string[]): Promise<Prepared>;
  /** Runs every program with every call, each from a clean start, in the order given. */
  run(programs: string[], calls: string[]): Promise<Ran>;
  /** The statements each spot ran, in order. Same order as `spots`. */
  trace(programs: string[], calls: string[], spots: Spot[]): Promise<Step[][]>;
}

/** Opens a fresh sandbox, does one request, throws the sandbox away. Throws Refusal. */
export interface Executor {
  (request: PrepareRequest): Promise<Prepared>;
  (request: RunRequest): Promise<Ran>;
  (request: TraceRequest): Promise<Step[][]>;
}

// ---- What src/engine/core.ts exports. It is trusted, runs outside the sandbox, and is the same file in both places.

export interface Program { lang: Lang; code: string; calls: string[] }
export interface Tried extends Edit { results: string[]; changed: number[] }
/** Everything the questions are chosen from. */
export interface Pool { program: Program; signature: string; base: string[]; tried: Tried[] }

export type RoundResult =
  | { kind: "full"; questions: [Question, Question, Question] }
  /** Only 2 new questions are possible. The class uses them. The practice pages treat this as "none". */
  | { kind: "short"; questions: [Question, Question] }
  /** Fewer than 2. "too_simple" when nothing was asked before, otherwise "used_up". */
  | { kind: "none"; reason: "too_simple" | "used_up" };

export type Explore = (exec: Executor, program: Program) => Promise<Pool>;
/** Chooses questions from a pool. No sandbox and no clock, so the same input always gives the same result. */
export type PickQuestions = (pool: Pool, asked: string[]) => RoundResult;
/** explore, pick, then trace for the explanations. If the trace fails, the questions still come back, with a shorter `why`. */
export type MakeRound = (exec: Executor, program: Program, asked: string[]) => Promise<RoundResult>;
/** How many rounds of three new questions a pool gives. Counts to 9 at most. "Try it" and the library check both use this. */
export type CountFullRounds = (pool: Pool) => number;
/** Works out questions again from their ids, for defence files. null for a question that does not fit the code. */
export type RebuildRound = (exec: Executor, program: Program, ids: string[]) => Promise<(Question | null)[]>;
/** What to say when there is no full round. Never suggests adding a call when `fixedCalls` is true or there are 5. */
export type ReasonText = (reason: "too_simple" | "used_up", where: { calls: number; fixedCalls: boolean }) => string;
