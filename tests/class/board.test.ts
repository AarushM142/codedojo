// The board page: AC-4.1, AC-4.2, AC-4.5, AC-4.6 and AC-4.7, with made-up data in the shape of `Board` (ARCHITECTURE.md, A12).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssignmentInfo, Board, BoardRow, StudentWork } from "../../src/class/api";
import { ApiFailure } from "../../src/class/client";
import BoardPage from "../../src/class/teach/Board";
import StudentPage from "../../src/class/teach/StudentDetail";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const assignment: AssignmentInfo = {
  id: "a1", classId: "c1", title: "Sum a list", instructions: "Add the numbers.", lang: "js",
  calls: ["sum([1, 2])"], closesAt: null, createdAt: "2026-12-28T10:00:00Z", closed: false, locked: true,
};
const round = (n: number, size: 2 | 3, right: number) => ({ n, size, right });
const row = (over: Partial<BoardRow> & Pick<BoardRow, "studentId" | "name">): BoardRow => ({
  verdict: "not_started", label: "Not started", action: "Wait", order: 5,
  first: null, latest: null, left: 0, openNow: false, usedUp: false, ...over,
});
const board = (rows: BoardRow[], at = "2026-12-28T10:00:00Z"): Board => ({ assignment, className: "Class 9B", rows, at });

const ada = row({ studentId: "s1", name: "Ada", verdict: "failed", label: "Failed defence", action: "Hold a viva", order: 1, first: round(1, 3, 0), latest: round(2, 3, 1) });
const ben = row({ studentId: "s2", name: "Ben", verdict: "defended", label: "Defended", action: "No action", order: 6, first: round(1, 3, 3) });
const cy = row({ studentId: "s3", name: "Cy", verdict: "partly", label: "Partly defended", action: "Ask about the missed question", order: 3, first: round(1, 2, 1) });
const dee = row({ studentId: "s4", name: "Dee", verdict: "not_started", label: "Not started", action: "Wait", order: 5 });
const eve = row({ studentId: "s5", name: "Eve", verdict: "not_finished", label: "Not finished", action: "Ask them to finish", order: 4, left: 1, openNow: true });

let host: HTMLDivElement;
let root: Root;
let visibility = "visible";

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  visibility = "visible";
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

/** Renders the page and lets its first load finish. */
async function render(load: (id: string) => Promise<Board>) {
  await act(async () => {
    root.render(createElement(BoardPage, { segments: ["teach", "assignment", "a1"], load }));
  });
}
const text = () => host.textContent ?? "";
const names = () => Array.from(host.querySelectorAll("tbody tr.row th")).map((th) => th.textContent);
const rowOf = (name: string) => Array.from(host.querySelectorAll("tbody tr.row")).find((tr) => tr.querySelector("th")?.textContent === name) as HTMLTableRowElement;

describe("board rows (AC-4.1)", () => {
  it("lists students worst first, then by name, including students who have not started", async () => {
    await render(async () => board([dee, ben, eve, ada, cy, row({ studentId: "s6", name: "Bo", verdict: "failed", label: "Failed defence", action: "Hold a viva", order: 1 })]));
    expect(names()).toEqual(["Ada", "Bo", "Cy", "Eve", "Dee", "Ben"]);
  });

  it("shows each verdict as a button with its label and its colour class", async () => {
    await render(async () => board([ada, ben, cy, dee]));
    expect(rowOf("Ada").querySelector("button.verdict")?.className).toContain("bad");
    expect(rowOf("Ada").querySelector("button.verdict")?.textContent).toBe("Failed defence");
    expect(rowOf("Ben").querySelector("button.verdict")?.className).toContain("good");
    expect(rowOf("Cy").querySelector("button.verdict")?.className).toContain("warn");
    expect(rowOf("Dee").querySelector("button.verdict")?.className).toContain("wait");
    expect(rowOf("Cy").textContent).toContain("Ask about the missed question");
  });

  it("shows a short round as Short round: n of 2 in the first round column", async () => {
    await render(async () => board([cy]));
    expect(rowOf("Cy").textContent).toContain("Short round: 1 of 2");
  });

  it("says No new questions left when the questions have run out", async () => {
    await render(async () => board([row({ ...ada, usedUp: true })]));
    expect(rowOf("Ada").textContent).toContain("No new questions left");
  });
});

describe("loading, empty, offline and error states (AC-4.6)", () => {
  it("shows Loading the board... before the first reply", async () => {
    await render(() => new Promise<Board>(() => undefined));
    expect(host.querySelector('p[role="status"]')?.textContent).toBe("Loading the board...");
  });

  it("says who to share the class code with when no student has joined", async () => {
    await render(async () => board([]));
    expect(text()).toContain("No students have joined yet. Share the class code.");
    expect(host.querySelector("table")).toBeNull();
  });

  it("keeps the rows and shows the time of the last good reply when the connection drops", async () => {
    let calls = 0;
    await render(async () => {
      calls += 1;
      if (calls === 1) return board([ada, ben], "2026-12-28T10:00:00Z");
      throw new ApiFailure(null, null, "Cannot reach the server.");
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Offline. Showing the board from ");
    expect(alert?.textContent).toContain("Trying again.");
    expect(names()).toEqual(["Ada", "Ben"]);
  });

  it("shows an error with a Try again button when the board fails and has no rows", async () => {
    let calls = 0;
    await render(async () => {
      calls += 1;
      if (calls === 1) throw new ApiFailure(500, "server", "Something went wrong. Try again.");
      return board([ada]);
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("The board did not load. Try again.");
    const retry = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "Try again");
    expect(retry).toBeDefined();
    await act(async () => { retry?.click(); });
    expect(names()).toEqual(["Ada"]);
  });

  it("says Assignment not found when the assignment does not exist", async () => {
    await render(async () => { throw new ApiFailure(404, "not_found", "Not found."); });
    expect(host.querySelector("h1")?.textContent).toBe("Assignment not found.");
  });
});

describe("live refresh (AC-4.2, AC-4.5)", () => {
  it("asks every 3 seconds while the page is visible, and at once when it becomes visible again", async () => {
    const load = vi.fn(async () => board([ada]));
    await render(load);
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(load).toHaveBeenCalledTimes(2);
    visibility = "hidden";
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(9000); });
    expect(load).toHaveBeenCalledTimes(2);
    visibility = "visible";
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("keeps an open row open when new results arrive, and updates it in place", async () => {
    let latest = ada;
    await render(async () => board([latest, ben]));
    const toggle = rowOf("Ada").querySelector("button.verdict") as HTMLButtonElement;
    await act(async () => { toggle.click(); });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(host.querySelector("tr.detail")?.textContent).toContain("Round 2");
    latest = row({ ...ada, latest: round(2, 3, 3), verdict: "defended", label: "Defended", action: "No action", order: 6 });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    const again = rowOf("Ada").querySelector("button.verdict") as HTMLButtonElement;
    expect(again.getAttribute("aria-expanded")).toBe("true");
    expect(again.textContent).toBe("Defended");
    expect(host.querySelector("tr.detail")).not.toBeNull();
  });

  it("gives up on a request that never answers, shows offline, keeps the rows and asks again; a late reply changes nothing", async () => {
    let calls = 0;
    const late: { resolve?: (value: Board) => void } = {};
    const load = vi.fn((): Promise<Board> => {
      calls += 1;
      if (calls === 1) return Promise.resolve(board([ada, ben]));
      if (calls === 2) return new Promise<Board>((resolve) => { late.resolve = resolve; });
      return Promise.resolve(board([row({ ...ada, verdict: "defended", label: "Defended", action: "No action", order: 6 }), ben]));
    });
    await render(load);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("Offline. Showing the board from ");
    expect(names()).toEqual(["Ada", "Ben"]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(load).toHaveBeenCalledTimes(3);
    expect(rowOf("Ada").querySelector("button.verdict")?.textContent).toBe("Defended");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await act(async () => { late.resolve?.(board([ada, ben])); });
    expect(rowOf("Ada").querySelector("button.verdict")?.textContent).toBe("Defended");
  });
});

describe("what the result does and does not prove (AC-4.7)", () => {
  it("states that the board does not prove a student cheated, and never says a student cheated", async () => {
    await render(async () => board([ada]));
    expect(text()).toContain("This shows what the defence did and did not show. It does not prove that a student cheated.");
    expect(text()).not.toMatch(/\b(is|was) a cheat\b|\bcheated on\b|\bcaught cheating\b/i);
  });
});

describe("one student's record (AC-4.3, opened from the board)", () => {
  const work: StudentWork = {
    student: { id: "s1", name: "Ada" }, assignment, row: ada,
    rounds: [{
      n: 1, at: "2026-12-28T10:05:00Z", code: "function sum(xs) { return xs.reduce((a, b) => a + b, 0); }",
      status: "finished" as const, size: 3 as const, right: 1,
      answers: [{
        index: 0, question: { id: "q1", kind: "value", prompt: "What does sum([1, 2]) give now?", file: "main.js", snippet: [], mode: "single", options: [{ id: "2", label: "2" }, { id: "3", label: "3" }] },
        chosen: ["2"], answer: ["3"], right: false, timedOut: false, seconds: 12, evidence: ["the loop starts at 0"], why: ["1 + 2 is 3"],
      }],
    }],
  };

  it("shows the student's name, the code, and each question with what they chose and the right answer", async () => {
    await act(async () => {
      root.render(createElement(StudentPage, { segments: ["teach", "assignment", "a1", "student", "s1"], load: async () => work }));
    });
    expect(host.querySelector("h1")?.textContent).toBe("Ada");
    expect(text()).toContain("function sum(xs)");
    expect(text()).toContain("What does sum([1, 2]) give now?");
    expect(text()).toContain("They chose: 2");
    expect(text()).toContain("Right answer: 3");
    expect(host.querySelector('a[href="#/teach/assignment/a1"]')).not.toBeNull();
  });

  it("says Student not found when the student is not in this assignment's class", async () => {
    await act(async () => {
      root.render(createElement(StudentPage, { segments: ["teach", "assignment", "a1", "student", "s9"], load: async () => { throw new ApiFailure(404, "not_found", "Not found."); } }));
    });
    expect(host.querySelector("h1")?.textContent).toBe("Student not found.");
  });
});
