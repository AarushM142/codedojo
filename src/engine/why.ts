// The reason shown after an answer. Trusted, and the same in the browser and on the server.
import { LIMITS, type Edit, type Step } from "./contract";

/** Why the change matters, then the first place where the two runs went different ways. `own` and `changed` are the traces of one call. */
export function whyChange(edit: Edit, call: string, own: Step[], changed: Step[]): string[] {
  let at = 0;
  while (at < own.length && own[at].name === changed[at]?.name) at++;
  const next = (run: Step[]) => {
    if (at >= run.length) return "had already finished";
    const t = run[at].text.replace(/[;{\s]+$/, "");
    return `ran “${t.length > 80 ? `${t.slice(0, 79)}…` : t}”`;
  };
  const parted = at < own.length || at < changed.length
    ? [`For ${call}, ${at === 0 ? "the two parted at once: yours" : `both versions took the same ${at === 1 ? "step" : `${at} steps`} first. Then yours`} ${next(own)}, and the changed one ${next(changed)}.`]
    : own.length < LIMITS.path ? [`For ${call}, both versions ran the same statements in the same order. The difference is in the values, not in the path.`] : [];
  return [edit.why, ...parted];
}

/** Nothing changed, so there is no reason yet. Filled in later. */
export function whyPlain(_call: string, _own: Step[]): string[] {
  return [];
}
