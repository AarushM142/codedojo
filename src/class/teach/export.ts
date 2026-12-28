import type { Sheet } from "../../ui/contract";
import { csvText } from "../../csv";
import type { Board, BoardRow, RoundScore, StudentWork } from "../api";

/** "Short round: 1 of 2", "3 of 3" or "None yet". The board, the CSV and the sheets use this. */
export const roundText = (score: RoundScore | null) =>
  score === null ? "None yet" : score.size === 2 ? `Short round: ${score.right} of 2` : `${score.right} of 3`;

const detailText = (score: RoundScore) =>
  `Round ${score.n}: ${score.right} of ${score.size} right${score.size === 2 ? " (short round)" : ""}.`;

/** The board as a CSV file, in the order of the board. Names and text are made safe for a spreadsheet by `cell`. */
export function boardCsv(board: Board): string {
  const head = ["Student", "Verdict", "Do next", "First round", "Latest round", "Round open now", "Rounds left early"];
  const lines = board.rows.map((r: BoardRow) => [r.name, r.label, r.action, roundText(r.first), roundText(r.latest), r.openNow ? "yes" : "no", r.left]);
  return csvText([head, ...lines]);
}

/** One printed viva sheet. `work` is the student's record; it is needed only when the student has a finished round. */
export function sheetOf(row: BoardRow, work: StudentWork | null): Sheet {
  const first = work?.rounds.find((r) => r.status === "finished") ?? null;
  const notes: string[] = [];
  if (row.usedUp) notes.push("There are no new questions left about this code.");
  if (row.left > 0) notes.push(`Rounds started and left early: ${row.left}.`);
  const missed = first
    ? first.answers.filter((a) => !a.right).map((a) => ({
      n: a.index + 1,
      prompt: a.question.prompt,
      file: a.question.file,
      snippet: a.question.snippet,
      said: a.chosen.join(", ") || "nothing",
      happened: [...a.evidence, ...(a.timedOut ? ["Ran out of time."] : [])].join(" ") || "No detail was recorded.",
    }))
    : [];
  return {
    key: row.studentId,
    name: row.name,
    tag: first && first.size === 2 ? "Short round" : undefined,
    work: first ? `Round ${first.n}` : "No finished round",
    label: row.label,
    action: row.action,
    notes,
    // A finished round always has 2 or 3 questions, as verdict.ts relies on.
    score: first ? detailText({ n: first.n, size: first.size as 2 | 3, right: first.right }) : "",
    missed,
  };
}

/** Saves a text file through the browser. The file has a byte order mark, so it is a text/csv file. */
export function downloadCsv(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
