// Runs inside a sandboxed iframe. It has no access to the page, its storage, or the network.
import * as React from "react";
import { createRoot } from "react-dom/client";
import { suites } from "../challenges/suites";
import type { FileMap, Question } from "../types";
import { anyRebuild, anyRound } from "./anycode";
import { buildRound, rebuild } from "./defence";
import { compileAll, loader, runSuite } from "./harness";

export type Job =
  | { type: "preview"; files: FileMap }
  | { type: "suite"; challenge: string; files: FileMap }
  | { type: "round"; challenge: string; files: FileMap; original: FileMap; editable: string[]; asked: string[] }
  | { type: "any"; code: string; calls: string[]; asked: string[] }
  /** Runs a student's file again: does the code pass, and what are the right answers? */
  | { type: "recheck"; challenge: string; files: FileMap; original: FileMap; editable: string[]; ids: string[] }
  | { type: "recheck-any"; code: string; calls: string[]; ids: string[] };
export interface Rechecked { passes: boolean; questions: (Question | null)[] }

const send = (message: unknown) => parent.postMessage(message, "*");
const show = (v: unknown) => (v instanceof Error ? v.message : typeof v === "object" ? JSON.stringify(v) : String(v));

function preview(files: FileMap) {
  const log = (level: string, text: string) => send({ type: "log", level, text });
  for (const level of ["log", "warn", "error"] as const) console[level] = (...args: unknown[]) => log(level, args.map(show).join(" "));
  addEventListener("error", (e) => { log("error", e.message); e.preventDefault(); });
  addEventListener("unhandledrejection", (e) => { log("error", `A promise was rejected and nothing handled it: ${show(e.reason)}`); e.preventDefault(); });
  try {
    const App = loader(compileAll(files), 900)("App").default;
    createRoot(document.getElementById("app")!, { onUncaughtError: (e) => log("error", `The app crashed: ${show(e)}`) }).render(React.createElement(App));
    send({ type: "done", result: null });
  } catch (err) {
    log("error", show(err));
    send({ type: "done", result: null });
  }
}

async function work(job: Exclude<Job, { type: "preview" }>): Promise<unknown> {
  if (job.type === "any") return anyRound(job.code, job.calls, job.asked);
  if (job.type === "recheck-any") return { passes: true, questions: anyRebuild(job.code, job.calls, job.ids) } satisfies Rechecked;
  const { tests, probes } = suites[job.challenge];
  if (job.type === "suite") return runSuite(job.files, tests);
  const input = { original: job.original, current: job.files, editable: job.editable, tests, probes };
  if (job.type === "round") return buildRound({ ...input, asked: job.asked });
  const suite = await runSuite(job.files, tests);
  return { passes: !suite.compileError && suite.results.every((t) => t.pass), questions: await rebuild(input, job.ids) } satisfies Rechecked;
}

addEventListener("message", async (event) => {
  if (event.source !== parent) return;
  // The key goes back with the answer. Code under test does not know it, so it cannot simply post a result of its own.
  const { key, job } = event.data as { key: string; job: Job };
  event.stopImmediatePropagation();
  if (job.type === "preview") return preview(job.files);
  // Broken apps reject promises on purpose. Keep that out of the browser console.
  addEventListener("unhandledrejection", (e) => e.preventDefault());
  addEventListener("error", (e) => e.preventDefault());
  console.log = console.warn = console.error = () => {};
  try {
    const result = await work(job);
    send({ type: "done", key, result });
  } catch (err) {
    send({ type: "failed", key, message: show(err) });
  }
});
send({ type: "ready" });
