// The file a student hands in, and what an instructor's browser makes of it.
// Everything in a file is a claim. The code and the answers are run again here. Names, times and pastes cannot be checked.
import { byId, challenges, unixLines } from "./challenges";
import { changedLines } from "./diff";
import { runJob } from "./sandbox";
import { rebuildRound } from "./engine/core";
import { browserExecutor } from "./engine/browser";
import { allPass, finished, largestOutsidePaste, markerName, originals, sameFiles, score, signalsOf, verdict, type Facts, type State, type Verdict, type Work } from "./store";
import type { Rechecked } from "./runner/entry";
import type { Answered, FileMap, Round } from "./types";

export const MAX_BYTES = 400_000;
const CODE = "code.ts";

interface ProofRound { n: number; at: number; files: FileMap; calls?: string[]; answers: Answered[] }
export interface Proof {
  format: "code-dojo"; version: 1; sample: boolean;
  name: string; title: string;
  /** A practice app, or "" for any other function. */
  challenge: string;
  calls: string[];
  files: FileMap;
  token: string; minutes: number; runs: number; hints: number; paste: number; passes: boolean;
  started: number; left: number;
  /** The first finished round, and the latest one if there were more. */
  rounds: ProofRound[];
}

const pick = (rounds: Round[]): ProofRound[] => {
  const done = rounds.map((r, i) => ({ n: i + 1, at: r.at, files: r.files, calls: r.calls, answers: r.answers })).filter((_, i) => finished([rounds[i]]).length);
  return done.length > 1 ? [done[0], done.at(-1)!] : done;
};

export function proofOf(s: State, w: Work): Proof {
  const base = { format: "code-dojo" as const, version: 1 as const, sample: false, name: s.name.trim() };
  if ("app" in w) {
    const x = s.sessions[w.app];
    return {
      ...base, title: byId(w.app)!.title, challenge: w.app, calls: [], files: x.files, token: x.token, minutes: x.activeSeconds / 60, runs: x.runs, hints: x.hints,
      paste: largestOutsidePaste(x), passes: allPass(x.last) && sameFiles(x.lastFiles, x.files), started: x.rounds.length, left: x.rounds.length - finished(x.rounds).length, rounds: pick(x.rounds),
    };
  }
  const x = s.any[w.any];
  return {
    ...base, title: x.title, challenge: "", calls: x.calls, files: x.files, token: "", minutes: 0, runs: 0, hints: 0, paste: 0, passes: true,
    started: x.rounds.length, left: x.rounds.length - finished(x.rounds).length, rounds: pick(x.rounds),
  };
}

const slug = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40);
export function saveFile(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
export const downloadProof = (p: Proof) =>
  saveFile(`defence-${slug(p.name) || "no-name"}-${slug(p.title)}.json`, JSON.stringify(p, null, 1), "application/json");

// ---- Reading a file. It comes from a stranger, so every field is checked and nothing extra is kept.

const no = (why: string): never => { throw new Error(why); };
const text = (v: unknown, max: number, what: string): string => (typeof v === "string" && v.length <= max ? v : no(`${what} is missing or too long`));
const number = (v: unknown, max: number, what: string): number => (typeof v === "number" && v >= 0 && v <= max ? v : no(`${what} is missing or out of range`));
const list = (v: unknown, min: number, max: number, what: string): any[] => (Array.isArray(v) && v.length >= min && v.length <= max ? v : no(`${what} is missing or has the wrong length`));

export function parseProof(raw: string): Proof {
  if (raw.length > MAX_BYTES) no("the file is too large");
  let p: any;
  try { p = JSON.parse(raw); } catch { no("it is not a defence file"); }
  if (p?.format !== "code-dojo" || p.version !== 1) no("it is not a defence file, or it comes from another version");
  const challenge = text(p.challenge, 20, "The app name");
  const app = challenge ? byId(challenge) ?? no("it names an app that is not here") : undefined;
  const readFiles = (v: any): FileMap => {
    if (!app) return { [CODE]: text(v?.[CODE], 6000, "The code") };
    // Read-only files always come from here, so nobody can pass by changing the simulated server.
    return Object.fromEntries(app.files.map((f) => [f.name, f.editable ? unixLines(text(v?.[f.name], 60_000, f.name)) : f.source]));
  };
  const readCalls = (v: unknown) => list(v, 2, 5, "The list of calls").map((c) => text(c, 200, "A call"));
  const strings = (v: unknown, max: number, what: string) => list(v, 0, max, what).map((s) => text(s, 2000, what));
  return {
    format: "code-dojo", version: 1, sample: p.sample === true, challenge,
    name: text(p.name, 60, "The name"), title: app ? app.title : text(p.title, 100, "The title"),
    calls: app ? [] : readCalls(p.calls),
    files: readFiles(p.files), token: text(p.token, 20, "The marker"),
    minutes: number(p.minutes, 1e6, "The time"), runs: number(p.runs, 1e6, "The number of runs"), hints: number(p.hints, 100, "The number of hints"), paste: number(p.paste, 1e7, "The paste size"),
    passes: p.passes === true, started: number(p.started, 1e4, "The number of rounds"), left: number(p.left, 1e4, "The number of rounds"),
    rounds: list(p.rounds, 0, 2, "The list of rounds").map((r) => ({
      n: number(r?.n, 1e4, "A round number"), at: number(r?.at, 1e15, "A round time"), files: readFiles(r?.files),
      calls: app || r?.calls === undefined ? undefined : readCalls(r.calls),
      answers: list(r?.answers, 3, 3, "A list of answers").map((a): Answered => ({
        id: text(a?.id, 2000, "A question"), kind: "probe", prompt: "", snippet: [], said: [], correct: [], evidence: [],
        chosen: strings(a?.chosen, 10, "A choice"), answer: strings(a?.answer, 10, "An answer"),
        right: a?.right === true, seconds: number(a?.seconds, 90, "A time"), timedOut: a?.timedOut === true,
      })),
    })),
  };
}

// ---- Rows for the instructor

export interface Row {
  id: string; proof: Proof; facts: Facts; verdict: Verdict;
  /** Where the row comes from, and what running it again showed. */
  source: "browser" | "sample" | "checked" | "mismatch";
  problems: string[];
  first?: ProofRound; latest?: ProofRound;
  lines: number;
  events: { at: number; text: string }[];
}

function rowOf(proof: Proof, source: Row["source"], problems: string[] = [], events: Row["events"] = []): Row {
  const marker = [proof.files, ...proof.rounds.map((r) => r.files)].map((f) => markerName(f, proof.token)).find(Boolean);
  const first = proof.rounds[0];
  const facts = { signals: proof.challenge ? signalsOf(proof.paste, marker) : [], passes: proof.passes, first: first ? score({ ...first, ids: [] }) : null };
  return {
    id: "", proof, source, problems, facts, verdict: verdict(facts), first, latest: proof.rounds[1],
    lines: proof.challenge ? changedLines(originals(proof.challenge), proof.files) : 0, events,
  };
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Runs a student's code again in this browser and marks the answers from that run, not from the file. */
export async function recheck(p: Proof): Promise<Row> {
  const problems: string[] = [];
  let passes = false;
  const rounds: ProofRound[] = [];
  try {
    // A student may add calls between rounds, so each round is marked with the calls it was asked about.
    const run = async (files: FileMap, ids: string[], calls = p.calls): Promise<Rechecked> => {
      const app = byId(p.challenge);
      if (!app) return { passes: true, questions: await rebuildRound(browserExecutor, { lang: "js", code: files[CODE], calls }, ids) };
      return runJob<Rechecked>({ type: "recheck", challenge: app.id, files, original: originals(app.id), editable: app.files.filter((f) => f.editable).map((f) => f.name), ids });
    };
    if (!p.rounds.length) passes = (await run(p.files, [])).passes;
    for (const r of p.rounds) {
      const result = await run(r.files, r.answers.map((a) => a.id), r.calls);
      const where = `Round ${r.n}`;
      if (r === p.rounds[0]) passes = result.passes;
      if (!result.passes) problems.push(`${where}: the code does not pass every check when it is run here`);
      if (new Set(r.answers.map((a) => a.id)).size < 3) problems.push(`${where}: the same question appears more than once`);
      let fits = true;
      const answers = r.answers.map((a, i): Answered => {
        const q = result.questions[i];
        if (!q) { fits = false; problems.push(`${where}, question ${i + 1}: this question does not fit the code`); return a; }
        const right = !a.timedOut && same(a.chosen, q.answer);
        if (!same(a.answer, q.answer)) problems.push(`${where}, question ${i + 1}: the file gives a different right answer from the run`);
        else if (right !== a.right) problems.push(`${where}, question ${i + 1}: the file says ${a.right ? "right" : "wrong"}, the run says ${right ? "right" : "wrong"}`);
        const label = (id: string) => q.options.find((o) => o.id === id)?.label ?? "An answer that was not offered";
        return { ...a, kind: q.kind, prompt: q.prompt, file: q.file, snippet: q.snippet, answer: q.answer, said: a.chosen.map(label), correct: q.answer.map(label), evidence: q.evidence, right };
      });
      // A round whose questions do not belong to the code says nothing, so it does not count either way.
      if (fits) rounds.push({ ...r, answers });
    }
    if (p.passes && !passes && !problems.length) problems.push("The file says every check passes. They do not when the code is run here");
  } catch (err) {
    problems.push(`The code could not be run here: ${(err as Error).message}`);
  }
  return rowOf({ ...p, passes, rounds }, problems.length ? "mismatch" : "checked", problems);
}

export function ownRows(s: State): Row[] {
  const apps = challenges.filter((c) => s.sessions[c.id]).map((c) => rowOf(proofOf(s, { app: c.id }), "browser", [], s.sessions[c.id].events));
  const any = Object.keys(s.any).filter((k) => s.any[k].rounds.length).map((k) => rowOf(proofOf(s, { any: k }), "browser"));
  return [...apps, ...any].map((r, i) => ({ ...r, id: `own ${i}`, proof: { ...r.proof, name: r.proof.name || "You" } }));
}

/** Made-up students. The files were made with this app, so the answers in them are real runs. */
export const sampleProofs = Object.values(import.meta.glob("../samples/*.json", { eager: true, import: "default" })) as Proof[];
export const sampleRows: Row[] = sampleProofs.map((p, i) => ({ ...rowOf(p, "sample"), id: `sample ${i}` }));

/** Files that do not match come first, then the verdicts from worst to best. */
export const byUrgency = (a: Row, b: Row) =>
  Number(b.source === "mismatch") - Number(a.source === "mismatch") || a.verdict.order - b.verdict.order || a.proof.name.localeCompare(b.proof.name);
export const actionOf = (r: Row) => (r.source === "mismatch" ? "Repeat the defence in person" : r.verdict.action);
export const needsTalk = (r: Row) => r.source === "mismatch" || r.verdict.order <= 4 || r.verdict.order === 6;
