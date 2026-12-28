// The one place the class verdict rules live (ARCHITECTURE.md, "Verdicts in a class").
import type { BoardRow, RoundScore, VerdictKey } from "./api";

/** The states of a round in the database. See "One round, start to finish". */
export type RoundStatus = "ready" | "asking" | "revealed" | "finished" | "left" | "too_simple" | "used_up";
export interface RoundFact { n: number; status: RoundStatus; size: 0 | 2 | 3; right: number }
export type Verdict = Pick<BoardRow, "verdict" | "label" | "action" | "order" | "first" | "latest" | "left" | "openNow" | "usedUp">;

const TEXT: Record<VerdictKey, { label: string; action: string; order: number }> = {
  failed: { label: "Failed defence", action: "Hold a viva", order: 1 },
  not_questionable: { label: "Could not be questioned, ask in person", action: "Ask in person", order: 2 },
  partly: { label: "Partly defended", action: "Ask about the missed question", order: 3 },
  not_finished: { label: "Not finished", action: "Ask them to finish", order: 4 },
  not_started: { label: "Not started", action: "Wait", order: 5 },
  defended: { label: "Defended", action: "No action", order: 6 },
};

const OPEN: RoundStatus[] = ["ready", "asking", "revealed"];

/** Rounds of 3: 0 or 1 right is failed, 2 partly, 3 defended. Rounds of 2: 0 failed, 1 partly, 2 defended. */
function fromScore(r: RoundScore): VerdictKey {
  if (r.size === 3) return r.right >= 3 ? "defended" : r.right === 2 ? "partly" : "failed";
  return r.right === 2 ? "defended" : r.right === 1 ? "partly" : "failed";
}

/** The verdict of one student's rounds in one assignment. The first finished round decides. */
export function verdictOf(facts: RoundFact[]): Verdict {
  const rounds = [...facts].sort((a, b) => a.n - b.n);
  const finished = rounds.filter((r) => r.status === "finished");
  const score = (r: RoundFact): RoundScore => ({ n: r.n, size: r.size as 2 | 3, right: r.right });
  const first = finished[0] ? score(finished[0]) : null;
  const latest = finished.length > 1 ? score(finished[finished.length - 1]) : null;
  const last = rounds.at(-1);
  const usedUp = last?.status === "used_up";

  let verdict: VerdictKey;
  if (first) verdict = fromScore(first);
  else if (!last) verdict = "not_started";
  else if (last.status === "too_simple") verdict = "not_questionable";
  else verdict = "not_finished";

  const action = verdict === "not_finished" && usedUp ? "Ask in person" : TEXT[verdict].action;
  return {
    verdict, label: TEXT[verdict].label, action, order: TEXT[verdict].order,
    first, latest,
    left: rounds.filter((r) => r.status === "left").length,
    openNow: rounds.some((r) => OPEN.includes(r.status)),
    usedUp,
  };
}
