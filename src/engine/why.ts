// The reason shown after an answer. Trusted, and the same in the browser and on the server.
import { LIMITS, type Edit, type Step } from "./contract";

/** The first line of a statement, which is all a trace keeps, as it reads after "begins". */
const quote = (text: string) => {
  const t = text.replace(/[;\s]+$/, "");
  return `“${t.length > 80 ? `${t.slice(0, 79)}…` : t}”`;
};

/** Why the change matters, then the first place where the two runs went different ways. `own` and `changed` are the traces of one call.
 * A trace also holds the statements that set the code up, so they are not counted or blamed on the call. */
export function whyChange(edit: Edit, call: string, own: Step[], changed: Step[]): string[] {
  let at = 0;
  while (at < own.length && own[at].name === changed[at]?.name) at++;
  const next = (run: Step[]) => {
    if (at >= run.length) return "had already finished";
    return `ran one that begins ${quote(run[at].text)}`;
  };
  const parted = at < own.length || at < changed.length
    ? [`Running your code for ${call}, ${at === 0 ? "the two versions parted at once. Yours" : "both versions ran the same statements at first. Then yours"} ${next(own)}, and the changed one ${next(changed)}.`]
    : own.length < LIMITS.path ? [`For ${call}, both versions ran the same statements in the same order. The difference is in the values, not in the path.`] : [];
  return [edit.why, ...parted];
}

/** Nothing changed, so the reason is the run itself: where the call got to. `own` is the trace of that call.
 * A trace also holds the statements that set the code up, and only the first line of each, so this claims no more than that. */
export function whyPlain(call: string, own: Step[]): string[] {
  if (!own.length) return [];
  const ran = own.length >= LIMITS.path ? `Running your code for ${call} took too many statements to follow to the end.`
    : `For ${call}, the last statement it started begins ${quote(own[own.length - 1].text)}.`;
  return ["Nothing was changed for this question. The answer is what your own code did when it was run.", ran];
}
