export type FileMap = Record<string, string>;
export type Group = "symptom" | "safety";

export interface TestResult { id: string; name: string; group: Group; pass: boolean; message?: string }
export interface SuiteResult { compileError?: string; results: TestResult[] }

export type LineType = "del" | "add" | "ctx";
export interface SnippetLine { type: LineType; text: string }

export interface Question {
  id: string;
  /** undo, change and probe are for the practice apps. value, plain and calls are for any function. */
  kind: "undo" | "change" | "probe" | "value" | "plain" | "calls";
  prompt: string;
  file?: string;
  snippet: SnippetLine[];
  mode: "multi" | "single";
  options: { id: string; label: string }[];
  /** Filled in by running the student's code, never written by hand. */
  answer: string[];
  /** What actually happened in the run, shown after answering. */
  evidence: string[];
  /** Why the change matters, and where the two runs parted. Shown after answering. */
  why?: string[];
}

export interface Answered {
  id: string; kind: Question["kind"]; prompt: string; file?: string; snippet: SnippetLine[];
  /** Option ids, and the same options as the student read them. */
  chosen: string[]; answer: string[]; said: string[]; correct: string[];
  evidence: string[]; right: boolean; seconds: number; timedOut: boolean;
}
/** One prediction round. It is saved when it starts, so its questions are used up even if the student leaves. */
export interface Round { at: number; files: FileMap; calls?: string[]; ids: string[]; answers: Answered[] }

export interface ChallengeFile { name: string; source: string; editable: boolean }
export interface ChallengeMeta {
  id: string;
  title: string;
  difficulty: number;
  minutes: number;
  topic: string;
  report: string;
  reproduce: string[];
  task: string;
  note?: string;
  hints: string[];
  lesson: string;
  typicalLines: number;
  entry: string;
  files: ChallengeFile[];
}
