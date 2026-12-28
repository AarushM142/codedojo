import { hunksOf, hunkSnippet, revertHunk } from "../diff";
import type { FileMap, Question, SnippetLine, SuiteResult } from "../types";
import { shuffled } from "../seed";
import { sameCode } from "./compile";
import { runProbe, runSuite, type ProbeDef, type TestDef } from "./harness";

const NONE = "none";
const failing = (r: SuiteResult) => r.results.filter((t) => !t.pass).map((t) => t.id);
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

interface Candidate { file: string; files: FileMap; snippet: SnippetLine[]; own: boolean; key: string; why?: string }

/** Lines with nothing to change in them: comments, imports and types. */
export const SKIP = /^\s*(\/\/|\*|\/\*|\{\/\*|import\b|type\b|export type\b|interface\b|export interface\b)/;

/** Names a line by its text, not its number, so adding a blank line or a comment does not make old questions look new. */
export function lineNames(rows: string[]): string[] {
  const seen: Record<string, number> = {};
  return rows.map((r) => { const t = r.trim(); seen[t] = (seen[t] ?? 0) + 1; return `${t}#${seen[t]}`; });
}

/** One candidate for each real change the student made, with only that change put back. */
export function undoCandidates(original: FileMap, current: FileMap): Candidate[] {
  const out: Candidate[] = [];
  for (const file of Object.keys(original)) {
    for (const h of hunksOf(file, original[file], current[file])) {
      const text = revertHunk(original[file], current[file], h.index);
      if (sameCode(file, text, current[file])) continue; // comment or spacing only
      const s = hunkSnippet(h).map((l): SnippetLine => ({ ...l, type: l.type === "add" ? "del" : l.type === "del" ? "add" : "ctx" }));
      const order = { ctx: 0, del: 0, add: 1 };
      // Show the student's lines leaving first, then the old lines coming back.
      const start = s.findIndex((l) => l.type !== "ctx");
      const end = s.length - [...s].reverse().findIndex((l) => l.type !== "ctx");
      const middle = s.slice(start, end).sort((a, b) => order[a.type] - order[b.type]);
      out.push({ file, files: { ...current, [file]: text }, snippet: [...s.slice(0, start), ...middle, ...s.slice(end)], own: true, key: `undo:${file}:${h.removed.trim()}>${h.added.trim()}` });
    }
  }
  const names = lineNames(out.map((c) => c.key));
  return out.map((c, i) => ({ ...c, key: names[i] }));
}

/** What to look for, what to put there, and why that can matter. */
export type Operator = [RegExp, string, string];
export const OPERATORS: Operator[] = [
  [/\bawait\s+/, "", "Without await the next line runs before the promise has settled, and a refusal is not caught here."],
  [/!==/, "===", "!== is true when the two sides differ. === is true when they are the same. The test is turned around."],
  [/([^=!])===/, "$1!==", "=== is true when the two sides are the same. !== is true when they differ. The test is turned around."],
  [/&&/, "||", "&& needs both sides to hold. || needs only one of them."],
  [/\|\|/, "&&", "|| needs only one side to hold. && needs both."],
  [/\+ 1\b/, "+ 2", "This adds 2 instead of 1."],
  [/^(\s*)set[A-Z]\w*\(.*\);\s*$/, "$1// (line removed)", "This line no longer runs, so nothing here updates that state."],
  [/\{ \.\.\.(\w+), /, "{ ", "The spread copied the existing fields. Without it, only the fields written here are left."],
];

/** Small edits to the student's own code. Lines they wrote come first. */
export function changeCandidates(original: FileMap, current: FileMap, editable: string[]): Candidate[] {
  const out: Candidate[] = [];
  for (const file of editable) {
    const oldLines = new Set(original[file].split("\n").map((l) => l.trim()));
    const rows = current[file].split("\n"), names = lineNames(rows);
    rows.forEach((row, i) => {
      if (SKIP.test(row)) return;
      OPERATORS.forEach(([find, put, why], op) => {
        const next = row.replace(find, put);
        if (next === row) return;
        const text = [...rows.slice(0, i), next, ...rows.slice(i + 1)].join("\n");
        if (sameCode(file, text, current[file])) return;
        const ctx = (l: string): SnippetLine => ({ type: "ctx", text: l });
        // Two functions can contain the same few lines. Show enough above the change to tell them apart.
        let from = Math.max(0, i - 2);
        const upTo = () => `\n${rows.slice(from, i + 3).join("\n")}\n`;
        while (from > 0 && `\n${current[file]}\n`.split(upTo()).length > 2) from--;
        out.push({
          file, files: { ...current, [file]: text }, own: !oldLines.has(row.trim()), why, key: `change:${file}:${names[i]}:${op}`,
          snippet: [...rows.slice(from, i).map(ctx), { type: "del", text: row }, { type: "add", text: next }, ...rows.slice(i + 1, i + 3).map(ctx)],
        });
      });
    });
  }
  return [...out.filter((c) => c.own), ...out.filter((c) => !c.own)];
}

interface Judged extends Candidate { answer: string[]; evidence: string[]; score: number }

async function judge(list: Candidate[], tests: TestDef[], limit: number): Promise<Judged[]> {
  const out: Judged[] = [];
  for (const c of list.slice(0, limit)) {
    const r = await runSuite(c.files, tests);
    if (r.compileError) continue; // "it does not compile" is not an interesting prediction
    const failed = failing(r);
    const all = failed.length === tests.length;
    out.push({
      ...c,
      answer: failed.length ? failed : [NONE],
      evidence: failed.length ? r.results.filter((t) => !t.pass).map((t) => `${t.name}: ${t.message}`) : ["Every check still passed."],
      score: (failed.length > 0 && !all ? 2 : failed.length === 0 ? 1 : 0) + (c.own ? 0.5 : 0),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

interface Input { original: FileMap; current: FileMap; editable: string[]; tests: TestDef[]; probes: ProbeDef[] }

/** What the checks showed for this copy of the code, after the sentence about the edit, if there is one. */
function reason(j: Judged, undo: boolean, tests: TestDef[]): string[] {
  const ran = `The checks were run with ${undo ? "this change of yours undone" : "the changed line"}.`;
  const n = j.answer[0] === NONE ? 0 : j.answer.length;
  // The first line of evidence is "name: message" for the first check in the answer.
  const name = tests.find((t) => t.id === j.answer[0])?.name ?? "";
  return [
    ...(j.why ? [j.why] : []),
    ...(n ? [`${ran} ${n === 1 ? "1 check" : `${n} checks`} failed.`, `${n === 1 ? "It was" : "The first was"} “${name}”: ${j.evidence[0].slice(name.length + 2).replace(/\.?$/, ".")}`]
      : [ran, "Every check still passed, so none of them notices this difference."]),
  ];
}

function asQuestion(j: Judged, tests: TestDef[]): Question {
  const undo = j.key.startsWith("undo:");
  return {
    id: j.key, kind: undo ? "undo" : "change", file: j.file, snippet: j.snippet, mode: "multi", answer: j.answer, evidence: j.evidence, why: reason(j, undo, tests),
    options: [...tests.map((t) => ({ id: t.id, label: t.name })), { id: NONE, label: "None. Every check still passes" }],
    prompt: undo ? "Suppose this change of yours is undone. Which checks fail?" : "Suppose one line of your code becomes this. Which checks fail?",
  };
}

async function askProbe(current: FileMap, p: ProbeDef): Promise<Question> {
  const result = await runProbe(current, p);
  // A result nobody expected joins the list, so the order must not give it away.
  const choices = shuffled([...new Set([...p.choices, result])], p.id + JSON.stringify(current), (c) => c);
  return {
    id: `probe:${p.id}`, kind: "probe", prompt: p.prompt, mode: "single",
    snippet: (p.code ?? "").split("\n").filter(Boolean).map((text) => ({ type: "ctx", text })),
    options: choices.map((c) => ({ id: c, label: c })), answer: [result], evidence: [`Your code gave: ${result}`],
    why: [`${p.code ? "The code above was run" : "The steps in the question were carried out"} against your code as it is, with nothing changed.`, `Result: ${result}. That is the right answer for your version.`],
  };
}

/** Builds three questions about this exact code that were not asked before. Each answer comes from a run made here. */
export async function buildRound(input: Input & { asked: string[] }): Promise<Question[]> {
  const { original, current, editable, tests, probes, asked } = input;
  const fresh = (c: { key: string }) => !asked.includes(c.key);
  const undos = await judge(undoCandidates(original, current).filter(fresh), tests, 6);
  const undo = undos.find((u) => u.score >= 1) ?? undos[0];
  const changes = (await judge(changeCandidates(original, current, editable).filter(fresh), tests, 10))
    .filter((c) => !undo || c.files[c.file] !== undo.files[undo.file]);
  const useful = changes.filter((c) => c.score >= 2 && (!undo || !same(c.answer, undo.answer)));
  const ranked = [...useful, ...changes.filter((c) => !useful.includes(c))];

  // One undo, one changed line, one fixed scenario. When a kind runs out, changed lines fill the gap.
  const probe = probes.find((p) => fresh({ key: `probe:${p.id}` }));
  const picked = [...(undo ? [undo] : []), ...ranked].slice(0, probe ? 2 : 3);
  const questions = picked.map((j) => asQuestion(j, tests));
  if (probe) questions.push(await askProbe(current, probe));
  if (questions.length < 3) throw new Error("There are no new questions left about this code. Questions are never asked twice. Writing your fix differently gives new ones.");
  return questions;
}

/** Works out the answers to questions named in a student's file. A question that does not fit the code gives null. */
export async function rebuild(input: Input, ids: string[]): Promise<(Question | null)[]> {
  const { original, current, editable, tests, probes } = input;
  const candidates = [...undoCandidates(original, current), ...changeCandidates(original, current, editable)];
  const out: (Question | null)[] = [];
  for (const id of ids) {
    const probe = probes.find((p) => id === `probe:${p.id}`);
    const [judged] = await judge(candidates.filter((c) => c.key === id), tests, 1);
    out.push(probe ? await askProbe(current, probe) : judged ? asQuestion(judged, tests) : null);
  }
  return out;
}
