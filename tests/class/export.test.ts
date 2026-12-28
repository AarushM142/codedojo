// The viva sheets and the CSV from the board: AC-3.10, AC-4.1, AC-4.4 (ARCHITECTURE.md, A13).
import { describe, expect, it } from "vitest";
import type { AssignmentInfo, Board, BoardRow, LockedAnswer, StudentWork } from "../../src/class/api";
import { boardCsv, sheetOf, roundText } from "../../src/class/teach/export";
import { cell, csvText } from "../../src/csv";

const assignment: AssignmentInfo = {
  id: "a1", classId: "c1", title: "Sum a list", instructions: "Add the numbers.", lang: "js",
  calls: ["sum([1, 2])"], closesAt: null, createdAt: "2026-12-28T10:00:00Z", closed: false, locked: true,
};
const row = (over: Partial<BoardRow> & Pick<BoardRow, "studentId" | "name">): BoardRow => ({
  verdict: "not_started", label: "Not started", action: "Wait", order: 5,
  first: null, latest: null, left: 0, openNow: false, usedUp: false, ...over,
});
const board = (rows: BoardRow[]): Board => ({ assignment, className: "Class 9B", rows, at: "2026-12-28T10:00:00Z" });

const question = {
  id: "q1", kind: "value" as const, prompt: "What does the loop add up?", file: "sum.js", mode: "single" as const,
  snippet: [{ type: "ctx" as const, text: "let total = 0;" }], options: [{ id: "a", label: "The list" }],
};
const answer = (index: number, right: boolean, over: Partial<LockedAnswer> = {}): LockedAnswer => ({
  index, question, chosen: right ? ["a"] : ["b"], answer: ["a"], right, timedOut: false, seconds: 4,
  evidence: right ? [] : ["The total was 0."], why: [], ...over,
});

describe("CSV cells (AC-4.4)", () => {
  it("puts a quote mark in front of text a spreadsheet would run as a formula", () => {
    for (const text of ["=HYPERLINK(\"x\")", "+1", "-Ada", "@sum", "\tTab"]) {
      expect(cell(text).startsWith("\"'")).toBe(true);
    }
  });

  it("leaves ordinary names alone and doubles quote marks", () => {
    expect(cell("Ada")).toBe("\"Ada\"");
    expect(cell("Say \"hi\"")).toBe("\"Say \"\"hi\"\"\"");
  });

  it("writes a byte order mark and CRLF line ends", () => {
    const text = csvText([["Student", "Verdict"], ["Ada", "Defended"]]);
    expect(text.startsWith("\ufeff")).toBe(true);
    expect(text.split("\r\n")).toHaveLength(2);
  });
});

describe("board CSV (AC-3.10, AC-4.1, AC-4.4)", () => {
  const rows = [
    row({ studentId: "s1", name: "=Ada", verdict: "partly", label: "Partly defended", action: "Ask about the missed question", order: 3, first: { n: 1, size: 2, right: 1 } }),
    row({ studentId: "s2", name: "Ben", verdict: "defended", label: "Defended", action: "No action", order: 6, first: { n: 1, size: 3, right: 3 }, latest: { n: 2, size: 3, right: 2 } }),
    row({ studentId: "s3", name: "Cy", verdict: "not_questionable", label: "Could not be questioned, ask in person", action: "Ask in person", order: 2, first: null }),
  ];

  it("has one header line and one line for each student, in board order", () => {
    const lines = boardCsv(board(rows)).split("\r\n");
    expect(lines[0]).toContain("\"Student\",\"Verdict\",\"Do next\",\"First round\",\"Latest round\"");
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain("\"'=Ada\"");
    expect(lines[3]).toContain("\"Cy\"");
  });

  it("labels a short round with its score out of 2, as the board does", () => {
    expect(roundText({ n: 1, size: 2, right: 1 })).toBe("Short round: 1 of 2");
    expect(roundText({ n: 1, size: 3, right: 3 })).toBe("3 of 3");
    expect(roundText(null)).toBe("None yet");
    expect(boardCsv(board(rows))).toContain("\"Short round: 1 of 2\"");
  });

  it("writes the verdict text that the board shows, including the one that is not a failure", () => {
    expect(boardCsv(board(rows))).toContain("\"Could not be questioned, ask in person\"");
  });
});

describe("viva sheet (AC-3.10, AC-4.3)", () => {
  it("lists the questions the student got wrong in the first finished round, with what they said", () => {
    const work: StudentWork = {
      student: { id: "s1", name: "Ada" }, assignment, row: row({ studentId: "s1", name: "Ada", verdict: "partly", label: "Partly defended", action: "Ask about the missed question", order: 3, first: { n: 1, size: 3, right: 2 } }),
      rounds: [{ n: 1, at: "2026-12-28T10:00:00Z", code: "let total = 0;", status: "finished", size: 3, right: 2, answers: [answer(0, true), answer(1, false), answer(2, true)] }],
    };
    const sheet = sheetOf(work.row, work);
    expect(sheet.name).toBe("Ada");
    expect(sheet.score).toBe("Round 1: 2 of 3 right.");
    expect(sheet.missed).toHaveLength(1);
    expect(sheet.missed[0]).toMatchObject({ n: 2, prompt: "What does the loop add up?", file: "sum.js", said: "b", happened: "The total was 0." });
  });

  it("marks a short round and says that nothing was missed when every answer is right", () => {
    const work: StudentWork = {
      student: { id: "s2", name: "Ben" }, assignment, row: row({ studentId: "s2", name: "Ben", verdict: "defended", label: "Defended", action: "No action", order: 6, first: { n: 1, size: 2, right: 2 } }),
      rounds: [{ n: 1, at: "2026-12-28T10:00:00Z", code: "", status: "finished", size: 2, right: 2, answers: [answer(0, true), answer(1, true)] }],
    };
    const sheet = sheetOf(work.row, work);
    expect(sheet.tag).toBe("Short round");
    expect(sheet.score).toBe("Round 1: 2 of 2 right (short round).");
    expect(sheet.missed).toEqual([]);
  });

  it("says there is no finished round to ask about when the student has none", () => {
    const sheet = sheetOf(row({ studentId: "s3", name: "Cy", verdict: "not_started", label: "Not started", action: "Wait", order: 5 }), null);
    expect(sheet.score).toBe("");
    expect(sheet.missed).toEqual([]);
  });
});
