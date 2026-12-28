import { beforeEach, describe, expect, it, vi } from "vitest";
import { unixLines } from "../src/challenges";
import { byUrgency, MAX_BYTES, parseProof, proofOf, recheck, sampleProofs, type Proof } from "../src/proof";
import { makeRound } from "../src/engine/core";
import { direct } from "./engine/direct";
import { buildRound, rebuild } from "../src/runner/defence";
import { runSuite } from "../src/runner/harness";
import { suites } from "../src/challenges/suites";
import { samples } from "../src/samples";
import { decodeAssignment, encodeAssignment } from "../src/ui/Any";
import { getState, mutate, originals, putRounds, updateSession } from "../src/store";
import type { Answered, FileMap, Question, Round } from "../src/types";

// The real sandbox needs a browser. Here the same work runs in the test's own page.
vi.mock("../src/sandbox", () => ({
  runJob: async (job: any) => {
    // The question engine runs here in the test's page, the same code as the sandbox runs in the browser.
    if (job.type === "engine") return direct(job.request);
    const suite = await runSuite(job.files, suites[job.challenge].tests);
    return { passes: !suite.compileError && suite.results.every((t) => t.pass), questions: await rebuild({ original: job.original, current: job.files, editable: job.editable, ...suites[job.challenge] }, job.ids) };
  },
}));
const solution = Object.values(import.meta.glob("../src/challenges/saved/solution/App.tsx", { query: "?raw", import: "default", eager: true }))[0] as string;
const files: FileMap = { ...originals("saved"), "App.tsx": unixLines(solution) };

const reply = (q: Question, right: boolean): Answered => {
  const chosen = right ? q.answer : [q.options.find((o) => !q.answer.includes(o.id))!.id];
  return { id: q.id, kind: q.kind, prompt: q.prompt, snippet: q.snippet, chosen, answer: q.answer, said: chosen, correct: q.answer, evidence: q.evidence, right, seconds: 5, timedOut: false };
};
const round = (qs: Question[], f: FileMap, right: number): Round => ({ at: 1, files: f, ids: qs.map((q) => q.id), answers: qs.map((q, i) => reply(q, i < right)) });
const again = (p: Proof, change: (p: any) => void = () => {}) => { const copy = JSON.parse(JSON.stringify(p)); change(copy); return recheck(parseProof(JSON.stringify(copy))); };
/** The three questions for a function of one's own, as the defend page asks them. */
async function questionsOf(code: string, calls: string[]): Promise<Question[]> {
  const r = await makeRound(direct, { lang: "js", code, calls }, []);
  if (r.kind !== "full") throw new Error(`expected three questions, got ${r.kind}`);
  return r.questions;
}

beforeEach(() => { localStorage.clear(); mutate(() => ({ name: "Asha" })); });
async function appProof(right: number) {
  const qs = await buildRound({ original: originals("saved"), current: files, editable: ["App.tsx"], asked: [], ...suites.saved });
  updateSession("saved", () => ({ files, runs: 2 }));
  putRounds({ app: "saved" }, () => [round(qs, files, right)]);
  return proofOf(getState(), { app: "saved" });
}
async function anyProof(right: number) {
  const { code, calls } = samples[0], f = { "code.ts": code };
  const qs = await questionsOf(code, calls);
  mutate(() => ({ any: { a: { title: "Lab 4", calls, files: f, rounds: [round(qs, f, right)] } } }));
  return proofOf(getState(), { any: "a" });
}

describe("a file from a student", () => {
  it("comes back with the same score and full questions", async () => {
    for (const p of [await appProof(1), await anyProof(2)]) {
      const row = await again(p);
      expect(row.problems).toEqual([]);
      expect(row.source).toBe("checked");
      expect(row.facts.first).toBe(p.rounds[0].answers.filter((a) => a.right).length);
      expect(row.first!.answers.every((a) => a.prompt && a.correct.length && a.evidence.length)).toBe(true);
    }
  });
  it("adding calls between rounds is not counted as a mismatch", async () => {
    const { code, calls } = samples[0], f = { "code.ts": code }, few = calls.slice(1, 3);
    const qs = await questionsOf(code, few);
    mutate(() => ({ any: { a: { title: "Lab 4", calls, files: f, rounds: [{ ...round(qs, f, 3), calls: few }] } } }));
    const row = await again(proofOf(getState(), { any: "a" }));
    expect(row.problems).toEqual([]);
    expect(row.facts.first).toBe(3);
  });
  it("a computer that stalls while the checks run does not turn an honest file into a mismatch", async () => {
    // Every press of Save is followed by 300 ms in which nothing else can run, as on a heavily loaded computer.
    const click = HTMLElement.prototype.click;
    const spy = vi.spyOn(HTMLElement.prototype, "click").mockImplementation(function (this: HTMLElement) {
      click.call(this);
      setTimeout(() => { const end = Date.now() + 300; while (Date.now() < end); }, 10);
    });
    try {
      const row = await again(sampleProofs.find((p) => p.name.endsWith("F"))!);
      expect(row.problems).toEqual([]);
      expect(row.source).toBe("checked");
    } finally { spy.mockRestore(); }
  });
  it("an edited answer does not match, and the run decides the score", async () => {
    const edits: ((p: any) => void)[] = [
      (p) => { p.rounds[0].answers[2].right = true; },
      (p) => { p.rounds[0].answers[2].answer = p.rounds[0].answers[2].chosen; p.rounds[0].answers[2].right = true; },
    ];
    for (const p of [await appProof(1), await anyProof(1)]) for (const edit of edits) {
      const row = await again(p, edit);
      expect(row.source).toBe("mismatch");
      expect(row.facts.first).toBe(1);
    }
  });
  it("swapped code, made-up questions and repeated questions do not match", async () => {
    const p = await appProof(3), any = await anyProof(3);
    expect((await again(p, (x) => { x.rounds[0].files["App.tsx"] = originals("saved")["App.tsx"]; })).source).toBe("mismatch");
    expect((await again(any, (x) => { x.rounds[0].answers[0].id = "calls:made up"; })).facts.first).toBeNull();
    expect((await again(any, (x) => { x.rounds[0].answers[1] = x.rounds[0].answers[0]; })).problems.join()).toContain("more than once");
  });
  it("a changed read-only file is ignored", async () => {
    const p = parseProof(JSON.stringify({ ...(await appProof(3)), files: { ...files, "api.ts": "export const saveProfile = async () => ({});" } }));
    expect(p.files["api.ts"]).toBe(originals("saved")["api.ts"]);
  });
  it("broken, huge and odd files are refused with a reason", async () => {
    const p = await anyProof(3), bad = (change: (x: any) => void) => () => { const x = JSON.parse(JSON.stringify(p)); change(x); parseProof(JSON.stringify(x)); };
    expect(() => parseProof("{oops")).toThrow(/not a defence file/);
    expect(() => parseProof("null")).toThrow(/not a defence file/);
    expect(() => parseProof(" ".repeat(MAX_BYTES + 1))).toThrow(/too large/);
    expect(bad((x) => { x.challenge = "__proto__"; })).toThrow(/not here/);
    expect(bad((x) => { x.name = { toString: 1 }; })).toThrow(/name/);
    expect(bad((x) => { x.rounds[0].answers.pop(); })).toThrow(/answers/);
    expect(bad((x) => { x.rounds = "many"; })).toThrow(/rounds/);
    expect(bad((x) => { x.paste = -1; })).toThrow(/paste/);
    expect(bad((x) => { x.files["code.ts"] = "x".repeat(6001); })).toThrow(/code/);
  });
  it("the sample class shows several verdicts, and every file still checks out", async () => {
    const rows = await Promise.all(sampleProofs.map((p) => again(p)));
    expect(rows.flatMap((r) => r.problems)).toEqual([]);
    expect(rows.every((r) => r.proof.sample && r.proof.name.startsWith("Sample student"))).toBe(true);
    expect(new Set(rows.map((r) => r.verdict.label)).size).toBeGreaterThanOrEqual(6);
    const order = rows.sort(byUrgency).map((r) => r.verdict.order);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe("assignment links", () => {
  const good = { title: "लैब 4: <b>search</b>", instructions: "Return -1 if missing.", calls: ["f(1)", "f(2)"] };
  it("survive a round trip as plain text", () => expect(decodeAssignment(encodeAssignment(good))).toEqual(good));
  it("hostile or damaged links are refused", () => {
    const enc = (v: unknown) => btoa(JSON.stringify(v));
    for (const link of ["%%%", "", "a".repeat(7000), enc({ title: "x" }), enc(["t", "i", "f(1)"]), enc(["t", "i", "f(1)", 2]), enc(["", "i", "f(1)", "f(2)"]), enc(["t", "x".repeat(1001), "f(1)", "f(2)"]), enc(["t", "i", "f(1)", "f".repeat(201)])]) {
      expect(decodeAssignment(link)).toBeNull();
    }
  });
});
