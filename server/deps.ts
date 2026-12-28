import type { Lang, Pool, Program, RoundResult } from "../src/engine/contract";

/** Postgres. `tx` runs everything in one transaction and rolls back when `work` throws. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<T[]>;
  tx<T>(work: (db: Db) => Promise<T>): Promise<T>;
}
/** Who a Supabase access token belongs to. null when it is missing, false, expired, anonymous or has no email. */
export interface Auth { instructor(token: string): Promise<{ id: string } | null> }

/** Thrown when the queue is full. http.ts turns it into 503 `busy`. */
export class Busy extends Error { constructor(readonly retryAfterSeconds = 10) { super("busy"); this.name = "Busy"; } }

/** Runs student code. Waits for its turn. Throws Refusal or Busy. `who` keeps instructors to one of the two places. */
export interface Engine {
  explore(program: Program, who: "student" | "instructor"): Promise<Pool>;
  makeRound(program: Program, asked: string[]): Promise<RoundResult>;
  /** Runs a one-line function. The last result is kept for 30 seconds. */
  healthy(): Promise<boolean>;
}
export interface Deps {
  db: Db; auth: Auth; engine: Engine;
  /** The only clock. SQL gets the time as a value and never calls now() for a round, so tests can move it. */
  now(): Date;
  config: { supabaseUrl: string; supabasePublishableKey: string; languages: Lang[]; trustProxy: boolean; version: string };
}
/** What requireInstructor and requireStudent in http.ts put on Hono's context. */
export interface Vars { instructor: { id: string }; student: { id: string; classId: string; name: string } }
