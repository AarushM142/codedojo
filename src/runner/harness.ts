import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { compile } from "./compile";
import type { FileMap, Group, SuiteResult } from "../types";

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const TEST_LATENCY = 20;
const LOOP_LIMIT = 200_000;

let ticks = 0;
if (typeof window !== "undefined") {
  const timer: any = setInterval(() => (ticks = 0), 50);
  timer?.unref?.();
}
function tick() {
  if (++ticks > LOOP_LIMIT) {
    ticks = 0;
    throw new Error("A loop ran too many times, so it was stopped.");
  }
}

export type Compiled = Record<string, string>;
export function compileAll(files: FileMap): Compiled {
  return Object.fromEntries(Object.entries(files).map(([n, s]) => [n, compile(n, s)]));
}

/** A fresh copy of every module, so no run can affect the next one. */
export function loader(compiled: Compiled, latency: number) {
  const cache: Record<string, { exports: any }> = {};
  const builtin: Record<string, any> = {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    sim: { wait: () => sleep(latency) },
  };
  return function load(id: string): any {
    if (builtin[id]) return builtin[id];
    const base = id.replace(/^\.\//, "");
    const name = [base, `${base}.ts`, `${base}.tsx`].find((n) => n in compiled);
    if (!name) throw new Error(`Cannot find module "${id}". Only react and the files shown are available.`);
    if (cache[name]) return cache[name].exports;
    const module = (cache[name] = { exports: {} as any });
    new Function("require", "module", "exports", "__tick", compiled[name])(load, module, module.exports, tick);
    return module.exports;
  };
}

// The same choice React makes for when to draw, so whatever React has queued runs first.
const turn = () => new Promise<void>((r) => {
  if (typeof setImmediate === "function") return void setImmediate(r);
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); r(); };
  port2.postMessage(null);
});
/**
 * Lets the app's time pass, then lets React draw. A stalled computer finds the app's timer and ours due together
 * and runs both before React draws, so without that last turn a check reads the old screen and fails working code.
 */
const pass = async (ms: number) => { await sleep(ms); await turn(); };

export interface Ctx {
  load(file: string): any;
  /** Reads an export and explains clearly when it is missing. */
  fn(file: string, name: string): (...args: any[]) => any;
  mount(): Promise<void>;
  text(): string;
  has(text: string): boolean;
  button(label: string): HTMLButtonElement;
  click(label: string): Promise<void>;
  type(selector: string, value: string): Promise<void>;
  waitFor(check: () => boolean, message: string, ms?: number): Promise<void>;
  settle(): Promise<void>;
}

export interface TestDef { id: string; name: string; group: Group; run(ctx: Ctx): Promise<void> }
export interface ProbeDef {
  id: string;
  prompt: string;
  code?: string;
  choices: string[];
  run(ctx: Ctx): Promise<string>;
}

export function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

/** React's production build shortens its errors to numbers. These are the ones beginners meet. */
function plain(message: string): string {
  if (message.includes("#301")) return "it sets state every time it draws, so React stopped it";
  if (message.includes("#185")) return "an effect keeps setting state, so React stopped it";
  if (message.includes("#31;")) return "it tries to show an object as text";
  return message;
}

async function withCtx<T>(compiled: Compiled, body: (ctx: Ctx) => Promise<T>): Promise<T> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  let crash: unknown = null;
  const root = createRoot(host, {
    onUncaughtError: (e) => { crash = e; },
    onCaughtError: () => {},
  });
  const load = loader(compiled, TEST_LATENCY);
  const guard = () => { if (crash) throw new Error(`The app crashed: ${plain((crash as Error)?.message ?? String(crash))}`); };
  const ctx: Ctx = {
    load,
    fn(file, name) {
      const value = load(file)[name];
      assert(typeof value === "function", `${file} no longer exports a function called ${name}`);
      return value;
    },
    async mount() {
      const App = load("App").default;
      assert(typeof App === "function", "App.tsx has no default export to show");
      flushSync(() => root.render(React.createElement(App)));
      await sleep(0);
      guard();
    },
    text: () => (host.textContent ?? "").replace(/\s+/g, " "),
    has: (t) => ctx.text().includes(t),
    button(label) {
      const found = [...host.querySelectorAll("button")].find((b) => (b.textContent ?? "").trim() === label);
      assert(found, `There is no “${label}” button on the page`);
      return found;
    },
    async click(label) {
      ctx.button(label).click();
      await sleep(1);
      guard();
    },
    async type(selector, value) {
      const input = host.querySelector<HTMLInputElement>(selector);
      assert(input, `The input ${selector} is missing from the page`);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await sleep(0);
      guard();
    },
    async waitFor(check, message, ms = 250) {
      // Never judged by the clock: a slow computer must give the same result as a fast one.
      for (const step of [TEST_LATENCY, ms]) {
        if (check()) return;
        await pass(step);
      }
      assert(check(), message);
    },
    settle: () => pass(TEST_LATENCY * 2.5),
  };
  try {
    return await body(ctx);
  } finally {
    try { root.unmount(); } catch { /* a crashed app may refuse to unmount */ }
    host.remove();
  }
}

export async function runSuite(files: FileMap, tests: TestDef[]): Promise<SuiteResult> {
  let compiled: Compiled;
  try {
    compiled = compileAll(files);
  } catch (err) {
    return { compileError: (err as Error).message, results: [] };
  }
  const results: SuiteResult["results"] = [];
  for (const t of tests) {
    const base = { id: t.id, name: t.name, group: t.group };
    try {
      await withCtx(compiled, t.run);
      results.push({ ...base, pass: true });
    } catch (err) {
      results.push({ ...base, pass: false, message: (err as Error)?.message ?? String(err) });
    }
  }
  return { results };
}

export async function runProbe(files: FileMap, probe: ProbeDef): Promise<string> {
  try {
    return await withCtx(compileAll(files), probe.run);
  } catch (err) {
    return `It throws: ${(err as Error)?.message ?? err}`;
  }
}
