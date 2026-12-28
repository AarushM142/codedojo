import type { Question } from "../types";

/** The only form in which a question may leave the server before it is locked in. */
export type PublicQuestion = Pick<Question, "id" | "kind" | "prompt" | "file" | "snippet" | "mode" | "options">;

/** Copies named fields, also inside lists. Never spread a Question into a response. */
export function toPublic(q: Question): PublicQuestion {
  return {
    id: q.id, kind: q.kind, prompt: q.prompt, file: q.file, mode: q.mode,
    snippet: q.snippet.map((l) => ({ type: l.type, text: l.text })), options: q.options.map((o) => ({ id: o.id, label: o.label })),
  };
}
