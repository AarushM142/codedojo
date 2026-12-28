import type { ReactNode } from "react";
import type { PublicQuestion } from "../engine/public";
import type { SnippetLine } from "../types";

/** src/ui/Question.tsx: one question, and its reveal once locked. It holds no timer, no storage and no network. */
export interface QuestionViewProps {
  question: PublicQuestion; index: number; size: number; secondsLeft: number;
  picked: string[]; onPick(ids: string[]): void;
  onLock(): void; onNext(): void; onLeave(): void;
  /** null until the answer is locked. */
  reveal: { answer: string[]; right: boolean; timedOut: boolean; evidence: string[]; why: string[] } | null;
  /** An answer is on its way, so the controls are off. */
  sending?: boolean;
  /** For example "Connection lost. Trying again." */
  notice?: ReactNode;
}

/** src/ui/Viva.tsx: one printed page for each student. */
export interface Sheet {
  key: string; name: string; tag?: string; work: string; label: string; action: string;
  notes: string[];
  /** For example "Short round: 1 of 2 right". Empty when no round was finished. */
  score: string;
  missed: { n: number; prompt: string; file?: string; snippet: SnippetLine[]; said: string; happened: string }[];
}
export interface VivaProps { sheets: Sheet[]; back(): void }
