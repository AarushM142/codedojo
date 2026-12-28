// The reason shown after an answer. Trusted, and the same in the browser and on the server.
import { LIMITS, type Edit, type Step } from "./contract";

/** A statement as it reads in a sentence. */
const quote = (text: string) => {
  const t = text.replace(/[;{\s]+$/, "");
  return `“${t.length > 80 ? `${t.slice(0, 79)}…` : t}”`;
};

/** Why the change matters, then the first place where the two runs went different ways. `own` and `changed` are the traces of one call. */
export function whyChange(edit: Edit, call: string, own: Step[], changed: Step[]): string[] {
  let at = 0;
  while (at < own.length && own[at].name === changed[at]?.name) at++;
  const next = (run: Step[]) => {
    if (at >= run.length) return "had already finished";
    return `ran ${quote(run[at].text)}`;
  };
  const parted = at < own.length || at < changed.length
    ? [`For ${call}, ${at === 0 ? "the two parted at once: yours" : `both versions took the same ${at === 1 ? "step" : `${at} steps`} first. Then yours`} ${next(own)}, and the changed one ${next(changed)}.`]
    : own.length < LIMITS.path ? [`For ${call}, both versions ran the same statements in the same order. The difference is in the values, not in the path.`] : [];
  return [edit.why, ...parted];
}

/** Nothing changed, so the reason is the run itself: how far the call got. `own` is the trace of that call. */
export function whyPlain(call: string, own: Step[]): string[] {
  if (!own.length) return [];
  const ran = own.length >= LIMITS.path ? `more than ${LIMITS.path - 1} statements, too many to follow to the end.`
    : own.length === 1 ? `one statement: ${quote(own[0].text)}.`
    : `${own.length} statements. The last one was ${quote(own[own.length - 1].text)}.`;
  return ["Nothing was changed for this question. The answer is what your own code did when it was run.", `For ${call}, it started ${ran}`];
}
