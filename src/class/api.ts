import type { Lang } from "../engine/contract";
import type { PublicQuestion } from "../engine/public";

// Dates are ISO 8601 strings in UTC. Ids are UUIDs.

export type ErrorCode =
  | "bad_request" | "sign_in" | "not_found" | "too_large" | "server"
  | "code_unusable" | "too_few_rounds" | "locked"
  | "wrong_code" | "class_archived" | "name_taken" | "bad_return_code" | "too_many_tries"
  | "assignment_closed" | "round_running" | "wrong_step" | "busy";
/** Every reply that is not 2xx. `message` is plain English and can be shown as it is. */
export interface ApiError { error: { code: ErrorCode; message: string; retryAfterSeconds?: number } }

export interface Health { ok: boolean; database: boolean; runner: boolean; version: string }
export interface Config { supabaseUrl: string; supabasePublishableKey: string; languages: Lang[] }

// ---- Instructor

export interface ClassInfo {
  id: string; name: string; joinCode: string; archived: boolean; createdAt: string;
  /** Named in the question before a class is deleted. */
  counts: { assignments: number; students: number; rounds: number };
}
export interface AssignmentInput { title: string; instructions: string; lang: Lang; calls: string[]; closesAt: string | null }
export interface AssignmentInfo extends AssignmentInput {
  id: string; classId: string; createdAt: string; closed: boolean;
  /** A student has started, so `calls` and `lang` cannot change. */
  locked: boolean;
}
export interface ClassDetail extends ClassInfo { assignments: AssignmentInfo[]; students: { id: string; name: string; joinedAt: string }[] }

export interface CreateClass { name: string }
export interface ChangeClass { name?: string; archived?: boolean; newJoinCode?: true }
/** `model` is run to count the rounds, then forgotten. It is never stored or logged. */
export interface CreateAssignment extends AssignmentInput { model: string }
/** `model` is required when `calls` or `lang` is sent. */
export type ChangeAssignment = Partial<AssignmentInput> & { model?: string };
export interface TryRequest { lang: Lang; calls: string[]; model: string }
/** `enough` is fullRounds >= 2. `message` says what to do when it is not. */
export interface TryResult { fullRounds: number; enough: boolean; message: string }
export interface ReturnCode { code: string; expiresAt: string }

export type VerdictKey = "failed" | "not_questionable" | "partly" | "not_finished" | "not_started" | "defended";
export interface RoundScore { n: number; size: 2 | 3; right: number }
export interface BoardRow {
  studentId: string; name: string;
  verdict: VerdictKey; label: string; action: string;
  /** Sort by this, then by name. 1 is the most urgent. */
  order: number;
  /** Finished rounds only. `latest` is null when there is just one. */
  first: RoundScore | null; latest: RoundScore | null;
  /** Rounds started and not finished, not counting one that is open now. */
  left: number;
  openNow: boolean;
  /** The latest code gave no new questions. The verdict stays. */
  usedUp: boolean;
}
export interface Board { assignment: AssignmentInfo; className: string; rows: BoardRow[]; at: string }

// ---- Rounds

/** A question after it was locked in or ran out of time. Answers appear in this type only. */
export interface LockedAnswer {
  index: number; question: PublicQuestion;
  chosen: string[]; answer: string[]; right: boolean; timedOut: boolean; seconds: number;
  evidence: string[]; why: string[];
}
export interface StudentWork {
  student: { id: string; name: string }; assignment: AssignmentInfo; row: BoardRow;
  rounds: { n: number; at: string; code: string; status: "open" | "finished" | "left" | "too_simple" | "used_up"; size: 0 | 2 | 3; right: number; answers: LockedAnswer[] }[];
}
export interface RoundView {
  id: string; assignmentId: string; n: number; size: 2 | 3; short: boolean;
  status: "ready" | "asking" | "revealed" | "finished" | "left";
  /** Index of the question on screen: the open one while "asking", the last locked one while "revealed". */
  current: number;
  /** Only while "asking". */
  asking: { question: PublicQuestion; secondsLeft: number } | null;
  /** Locked questions, oldest first. */
  locked: LockedAnswer[];
}

// ---- Student

/** `browser` is a random id kept in this browser. It is used only to count wrong codes. */
export type JoinRequest = { browser: string; joinCode: string; name: string } | { browser: string; returnCode: string };
export interface Joined { token: string; student: { id: string; name: string }; class: { id: string; name: string } }
export interface StudentAssignment {
  id: string; title: string; instructions: string; lang: Lang; calls: string[]; closesAt: string | null; closed: boolean;
  finished: RoundScore[]; notice: "too_simple" | "used_up" | null;
}
export interface Me { student: { id: string; name: string }; class: { id: string; name: string; archived: boolean }; assignments: StudentAssignment[] }
/** The browser makes `requestId` once for each press of the button and sends the same one when it retries. */
export interface SubmitCode { requestId: string; code: string }
export type Submitted =
  | { kind: "round"; round: RoundView }
  /** The code is stored. `message` tells the student what happens now. */
  | { kind: "none"; reason: "too_simple" | "used_up"; message: string };
/** null when the 90 seconds ran out in the browser. */
export interface SendAnswer { chosen: string[] | null }
