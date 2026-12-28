// AC-0.2: the split engine asks the same questions as the engine recorded before the split (tests/engine/recorded.json).
// Each recorded round is asked again with the same code, calls and earlier questions. A round that the old engine refused
// must still be refused, or give only a short or empty round with the same reason. No recorded function was ended by the old 400 ms
// clock (tests/engine/record.ts --free gives the same output), so no difference is allowed.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { rebuildRound, makeRound, reasonText } from "../../src/engine/core";
import type { Program } from "../../src/engine/contract";
import { direct } from "./direct";

interface RecordedRound { questions?: { id: string }[]; rebuilt?: unknown[]; error?: string }
interface RecordedFunction { name: string; code: string; calls: string[]; rounds: RecordedRound[] }
const recorded = JSON.parse(readFileSync("tests/engine/recorded.json", "utf8")) as RecordedFunction[];

describe("the split engine asks what the recorded engine asked (AC-0.2)", () => {
  for (const fn of recorded) {
    it(`${fn.name}: every recorded round matches, and refusals stay refusals`, async () => {
      const program: Program = { lang: "js", code: fn.code, calls: fn.calls };
      const asked: string[] = [];
      for (const round of fn.rounds as RecordedRound[]) {
        if (round.questions) {
          const r = await makeRound(direct, program, asked);
          expect(r.kind).toBe("full");
          if (r.kind !== "full") return;
          expect(r.questions).toEqual(round.questions);
          const ids = round.questions.map((q) => q.id);
          expect(await rebuildRound(direct, program, ids)).toEqual(round.rebuilt);
          asked.push(...ids);
          continue;
        }
        // The old engine threw here. The new one must not produce three questions, and must give the same message.
        let r;
        try {
          r = await makeRound(direct, program, asked);
        } catch (err) {
          expect((err as Error).message).toBe(round.error);
          return;
        }
        if (r.kind === "full") throw new Error(`${fn.name} asked three questions where the recorded engine refused: ${round.error}`);
        if (r.kind === "none") expect(reasonText(r.reason, { calls: fn.calls.length, fixedCalls: false })).toBe(round.error);
        else expect([reasonText("too_simple", { calls: fn.calls.length, fixedCalls: false }), reasonText("used_up", { calls: fn.calls.length, fixedCalls: false })]).toContain(round.error);
        return;
      }
    });
  }
});
