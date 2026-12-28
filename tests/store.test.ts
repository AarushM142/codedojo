import { beforeEach, describe, expect, it, vi } from "vitest";
import { getState, isOwnText, markerName, mutate, noteCopy, notePaste, openElsewhere, originals, putRounds, releaseRound, roundsOf, sessionOf, signalsOf, startRound, overtaken, unsaved, updateSession, verdict } from "../src/store";
import { ownRows } from "../src/proof";
import type { Round } from "../src/types";

vi.mock("../src/sandbox", () => ({ runJob: () => { throw new Error("not used here"); } }));
const KEY = "code-dojo.v2";
beforeEach(() => { localStorage.clear(); mutate(() => ({})); });
const own = () => ownRows(getState())[0];
const passing = { results: [{ id: "a", name: "a", group: "symptom" as const, pass: true }] };
const run = () => updateSession("saved", (s) => ({ runs: s.runs + 1, last: passing, lastFiles: s.files }));
const round = (right: number): Round => ({
  at: 1, files: originals("saved"), ids: ["1", "2", "3"],
  answers: [0, 1, 2].map((i) => ({ id: String(i + 1), kind: "probe", prompt: "", snippet: [], chosen: [], answer: [], said: [], correct: [], evidence: [], right: i < right, seconds: 1, timedOut: false })),
});

describe("the eight verdicts", () => {
  const ai = ["Pasted"], cases: [string, string[], boolean, number | null][] = [
    ["AI use suspected. Failed defence", ai, true, 1], ["Failed defence", [], true, 0], ["AI use suspected. Not defended", ai, true, null], ["AI use suspected. Partly defended", ai, true, 2],
    ["AI use suspected. Defended", ai, true, 3], ["Partly defended", [], true, 2], ["Defended", [], true, 3], ["Not finished", [], true, null],
  ];
  it.each(cases)("%s", (label, signals, passes, first) => {
    const v = verdict({ signals, passes, first });
    expect(v.label).toBe(label);
    expect(v.order).toBe(cases.findIndex((c) => c[0] === label) + 1);
  });
  it("a sign without passing code is not finished", () => expect(verdict({ signals: ai, passes: false, first: null }).label).toBe("Not finished"));
  it("the first finished round decides, not the best or the abandoned one", () => {
    putRounds({ app: "saved" }, () => [{ ...round(0), answers: [] }, round(1), round(3)]);
    expect(own().verdict.label).toBe("Failed defence");
    expect(own().first!.n).toBe(2);
    expect(own().latest!.n).toBe(3);
    expect(own().proof.left).toBe(1);
  });
});

describe("signs of AI use", () => {
  it("cutting and pasting the original file is not a sign", () => {
    const text = originals("saved")["App.tsx"];
    noteCopy("saved", text);
    updateSession("saved", () => ({ files: { ...originals("saved"), "App.tsx": "" } }));
    notePaste("saved", text.replace(/\n/g, "\r\n"), "App.tsx");
    updateSession("saved", () => ({ files: originals("saved") }));
    run();
    expect(own().facts.signals).toEqual([]);
    expect(own().lines).toBe(0);
  });
  it("a 1,210 character paste from outside is a sign, however many runs follow", () => {
    notePaste("saved", "x".repeat(1210), "App.tsx");
    for (let i = 0; i < 5; i++) run();
    expect(own().facts.signals).toEqual(["Pasted 1,210 characters from outside the editor"]);
    expect(own().verdict.label).toBe("AI use suspected. Not defended");
  });
  it("299 characters are not a sign and 300 are", () => { expect(signalsOf(299, undefined)).toEqual([]); expect(signalsOf(300, undefined)).toHaveLength(1); });
  it("text cut earlier and edited code count as your own", () => {
    expect(isOwnText("const a = 1;", ["x\nconst a = 1;\ny"], {})).toBe(true);
    expect(isOwnText("const a = 1;", [], { f: "const a = 2;" })).toBe(false);
  });
  it("the marker counts in code, not in comments, text or another session", () => {
    const token = sessionOf("saved").token, at = (code: string) => markerName({ "App.tsx": code }, token);
    expect(token).toMatch(/^safe_[a-z0-9]{4}_$/);
    expect(at(`const ${token}save = 1;`)).toBe(`${token}save`);
    expect(at(`// ${token}save\n/* ${token}x */ const a = "${token}y";`)).toBeUndefined();
    expect(at("const safe_zzzzz_save = 1;")).toBeUndefined();
  });
  it("the marker stops counting when it is gone from the code", () => {
    updateSession("saved", (s) => ({ files: { ...s.files, "App.tsx": `const ${s.token}a = 1;` } }));
    expect(own().facts.signals).toHaveLength(1);
    updateSession("saved", () => ({ files: originals("saved") }));
    expect(own().facts.signals).toEqual([]);
  });
});

describe("several tabs", () => {
  it("a run saved by another tab is kept", () => {
    run();
    const other = JSON.parse(localStorage[KEY]);
    other.sessions.saved.runs = 7;
    localStorage[KEY] = JSON.stringify(other);
    run();
    expect(sessionOf("saved").runs).toBe(8);
  });
  it("a round in another tab blocks a new one until it expires", () => {
    mutate(() => ({ open: { owner: "other", until: Date.now() + 1000 } }));
    expect(openElsewhere(getState())).toBe(true);
    expect(startRound({ app: "saved" }, round(0))).toBe(false);
    mutate(() => ({ open: { owner: "other", until: Date.now() - 1 } }));
    expect(startRound({ app: "saved" }, round(0))).toBe(true);
    expect(roundsOf({ app: "saved" })).toHaveLength(1);
    expect(openElsewhere(getState())).toBe(false);
    releaseRound();
    expect(getState().open).toBeNull();
  });
});

describe("storage that is full", () => {
  it("a change that cannot be saved is kept in memory and reported, until a later write succeeds", () => {
    expect(unsaved()).toBe(false);
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    run(); run();
    expect(unsaved()).toBe(true);
    expect(sessionOf("saved").runs).toBe(2);
    full.mockRestore();
    run();
    expect(unsaved()).toBe(false);
    expect(JSON.parse(localStorage[KEY]).sessions.saved.runs).toBe(3);
  });
});

describe("a tab that could not save, while another tab did", () => {
  it("does not write over the other tab's work once there is room again", () => {
    run();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    run();
    full.mockRestore();
    expect(overtaken()).toBe(false);
    const other = JSON.parse(localStorage[KEY]);
    other.drafts.own = { code: "from the other tab", calls: "" };
    localStorage[KEY] = JSON.stringify(other);
    expect(overtaken()).toBe(true);
    run(); run();
    expect(localStorage[KEY]).toBe(JSON.stringify(other));
    expect(unsaved()).toBe(true);
    expect(sessionOf("saved").runs).toBe(4);
  });
});
