// The engine the API uses. The questions are chosen here, outside the student's process. Only the runs are sent to the
// executor, and every operation waits in the queue for a place first.
import { fileURLToPath } from "node:url";
import { explore, makeRound } from "../src/engine/core";
import type { RoundResult, Program } from "../src/engine/contract";
import type { Engine } from "./deps";
import { createExecutor, denoBinary } from "./executor";
import { createQueue } from "./queue";

export interface EngineOptions {
  /** The runner file. The built server has it next to main.js. */
  runner?: string;
  /** The Deno program. Defaults to DENO_PATH, or the binary from the `deno` npm package. */
  deno?: string;
  /** Real memory at which a run is stopped. Defaults to RUN_MEMORY_LIMIT_MB, or 400. */
  memoryMb?: number;
  /** Runs at once. Defaults to RUN_SLOTS, or 1. */
  slots?: number;
}

function number(text: string | undefined, fallback: number, name: string): number {
  if (text === undefined || text === "") return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a whole number of 1 or more. See .env.example.`);
  return value;
}

export function createEngine(options: EngineOptions = {}): Engine {
  const env = process.env;
  if (env.NODE_ENV === "production" && process.platform !== "linux") {
    throw new Error("The code runner needs Linux in production: the memory limit is enforced by the operating system there.");
  }
  const runner = options.runner ?? fileURLToPath(new URL("./runner-js.js", import.meta.url));
  const memoryMb = options.memoryMb ?? number(env.RUN_MEMORY_LIMIT_MB, 400, "RUN_MEMORY_LIMIT_MB");
  const slots = options.slots ?? number(env.RUN_SLOTS, 1, "RUN_SLOTS");
  const executor = createExecutor({ runner, deno: options.deno ?? denoBinary(), memoryMb });
  const queue = createQueue({ slots });
  let lastHealth: { at: number; ok: boolean } | undefined;

  return {
    explore: (program: Program, who) => queue.run(() => explore(executor, program), who),
    makeRound: (program: Program, asked: string[]): Promise<RoundResult> =>
      queue.run(() => makeRound(executor, program, asked), "student"),
    healthy: async () => {
      if (lastHealth && Date.now() - lastHealth.at < 30_000) return lastHealth.ok;
      let ok = false;
      try {
        await executor({ op: "prepare", lang: "js", code: "function add(a, b) { return a + b; }", calls: ["add(1, 2)", "add(2, 3)"] });
        ok = true;
      } catch {
        ok = false;
      }
      lastHealth = { at: Date.now(), ok };
      return ok;
    },
  };
}
