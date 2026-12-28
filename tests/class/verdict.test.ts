// The verdict rules of "Verdicts in a class" (ARCHITECTURE.md) and AC-3.4, AC-3.10, AC-3.11.
import { describe, expect, it } from "vitest";
import { verdictOf, type RoundFact } from "../../src/class/verdict";

const fin = (n: number, size: 2 | 3, right: number): RoundFact => ({ n, status: "finished", size, right });
const other = (n: number, status: RoundFact["status"]): RoundFact => ({ n, status, size: 0, right: 0 });

describe("verdictOf", () => {
  it("is not started with no rounds", () => {
    expect(verdictOf([])).toEqual({
      verdict: "not_started", label: "Not started", action: "Wait", order: 5,
      first: null, latest: null, left: 0, openNow: false, usedUp: false,
    });
  });

  it("is defended for 3 of 3 and for 2 of 2, with no action", () => {
    expect(verdictOf([fin(1, 3, 3)])).toMatchObject({ verdict: "defended", label: "Defended", action: "No action", order: 6 });
    expect(verdictOf([fin(1, 2, 2)])).toMatchObject({ verdict: "defended", label: "Defended", action: "No action" });
  });

  it("is partly defended for 2 of 3 and for 1 of 2", () => {
    expect(verdictOf([fin(1, 3, 2)])).toMatchObject({ verdict: "partly", label: "Partly defended", action: "Ask about the missed question", order: 3 });
    expect(verdictOf([fin(1, 2, 1)])).toMatchObject({ verdict: "partly", label: "Partly defended" });
  });

  it("is failed defence for 0 or 1 of 3, and for 0 of 2 (AC-3.10)", () => {
    expect(verdictOf([fin(1, 3, 1)])).toMatchObject({ verdict: "failed", label: "Failed defence", action: "Hold a viva", order: 1 });
    expect(verdictOf([fin(1, 3, 0)])).toMatchObject({ verdict: "failed" });
    expect(verdictOf([fin(1, 2, 0)])).toMatchObject({ verdict: "failed" });
  });

  it("gives the first finished round's score as the verdict, and later rounds change nothing (AC-3.4)", () => {
    const v = verdictOf([fin(1, 3, 0), fin(2, 3, 3)]);
    expect(v.verdict).toBe("failed");
    expect(v.first).toEqual({ n: 1, size: 3, right: 0 });
    expect(v.latest).toEqual({ n: 2, size: 3, right: 3 });
  });

  it("gives latest as null when there is only one finished round", () => {
    expect(verdictOf([fin(1, 3, 2), other(2, "left")]).latest).toBeNull();
  });

  it("says could not be questioned when the first round is too simple (AC-3.11)", () => {
    expect(verdictOf([other(1, "too_simple")])).toMatchObject({
      verdict: "not_questionable", label: "Could not be questioned, ask in person", action: "Ask in person", order: 2,
    });
  });

  it("is not finished while a round is open, and counts the rounds left early", () => {
    const v = verdictOf([other(1, "left"), { n: 2, status: "asking", size: 3, right: 0 }]);
    expect(v).toMatchObject({ verdict: "not_finished", label: "Not finished", action: "Ask them to finish", order: 4, left: 1, openNow: true, usedUp: false });
  });

  it("keeps the verdict after the questions run out, and asks in person when nothing was finished", () => {
    const kept = verdictOf([fin(1, 3, 3), other(2, "used_up")]);
    expect(kept).toMatchObject({ verdict: "defended", usedUp: true });
    const none = verdictOf([other(1, "used_up")]);
    expect(none).toMatchObject({ verdict: "not_finished", action: "Ask in person", usedUp: true });
  });

  it("does not count a too simple row as used up", () => {
    expect(verdictOf([fin(1, 3, 3), other(2, "too_simple")]).usedUp).toBe(false);
  });
});
