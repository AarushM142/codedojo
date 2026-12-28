// The only file that starts a process. Student code runs in a new Deno process with no permissions, an empty environment and
// a memory and output limit. On Linux the operating system enforces the memory limit (prlimit), and a watchdog stops it at
// the resident memory the settings allow. Windows and macOS are for development only and print one warning.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { LIMITS, Refusal, type Executor, type ExecRequest, type RefusalCode } from "../src/engine/contract";
import { hasImportSyntax, IMPORTS_TEXT } from "./runner/guard";

export type Stop = "memory" | "output" | "time";
/** `refused` means the script was never started: it has import syntax. */
export interface Finished { stop?: Stop; refused?: "imports"; code: number | null; stdout: string; elapsedMs: number; diskBytes: number }
/** Runs started and still running, and the most running at once. Read by the tests. */
export const runners = { started: 0, running: 0, peak: 0 };

/**
 * Bytes in the run folder, so a test can see what a run left on disk. Links count as themselves: Deno puts a link to its
 * own binary in the folder, and following it would count the binary.
 */
function folderBytes(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((total, entry) => {
    const path = join(dir, entry.name);
    return total + (entry.isDirectory() ? folderBytes(path) : lstatSync(path).size);
  }, 0);
}
/** `trusted` is only for the runner, which is our own bundle. Every other script is checked for import syntax first. */
export interface SpawnLimits { timeMs: number; memoryMb: number; denoPath?: string; trusted?: boolean }

/** Output over this is a stop. Standard error is kept only as far as the memory check needs it. */
const OUTPUT_CAP = 1024 * 1024;
const ERROR_CAP = 64 * 1024;
/** What V8 or the system prints when it runs out of memory and aborts: no JavaScript can catch these. */
const MEMORY_DEATH = /out of memory|Failed to reserve virtual memory|Allocation failed|Array buffer allocation failed/i;
/** The 768 MB kernel limit: Deno reserves more than it uses, so this is not the watchdog's number. */
const KERNEL_DATA_LIMIT = 805306368;
/**
 * Largest file a run may write, in bytes (prlimit --fsize). Deno writes its own V8 code cache for the runner, about 2 MB, in
 * the run folder on every run, so the limit is above that. A student cannot write a file otherwise: the storage APIs are removed.
 */
const FILE_LIMIT = 4 * 1024 * 1024;
/** CPU seconds (prlimit --cpu). The kernel ends a run that uses this much even when the server that started it is gone. */
const CPU_SECONDS = 10;
const PAGE_BYTES = 4096;
/** Time by request. A stop becomes "ran for too long". */
const TIME_MS = { prepare: 2000, run: 8000, trace: 4000 } as const;
const STOP_TEXT: Record<Stop, string> = {
  memory: "This code used too much memory.",
  output: "This code printed too much.",
  time: "This code ran for too long.",
};
const STOPPED_TEXT = "This code was stopped before it could be checked.";

let warned = false;

function residentBytes(pid: number): number {
  try {
    return Number(readFileSync(`/proc/${pid}/statm`, "utf8").split(" ")[1]) * PAGE_BYTES;
  } catch {
    return 0;
  }
}

/** The Deno program: DENO_PATH, or the binary the `deno` npm package installed for this computer. */
export function denoBinary(): string {
  if (process.env.DENO_PATH) return process.env.DENO_PATH;
  const require = createRequire(import.meta.url);
  const platform = process.platform === "linux" ? `linux-${process.arch}-glibc` : `${process.platform}-${process.arch}`;
  return require.resolve(`@deno/${platform}/${process.platform === "win32" ? "deno.exe" : "deno"}`);
}

/** A script file with import syntax in it. An unreadable or invalid file is left to Deno to report. */
function importsInFile(script: string): boolean {
  try {
    return hasImportSyntax(readFileSync(script, "utf8"));
  } catch {
    return false;
  }
}

/**
 * Runs one script with Deno and no permissions. `input` is written to its standard input, which is then closed.
 * Stops it when it runs past `timeMs`, passes `memoryMb` of resident memory, or prints more than 1 MB.
 * The script is a file path. Tests pass raw scripts through it too, so they run with the same limits.
 */
export function spawnLimited(script: string, input: string, limits: SpawnLimits): Promise<Finished> {
  const linux = process.platform === "linux";
  if (!linux && !warned) {
    warned = true;
    console.warn("The memory and output limits need Linux. This run has only the time limit.");
  }
  if (!limits.trusted && importsInFile(script)) {
    return Promise.resolve({ refused: "imports", code: null, stdout: "", elapsedMs: 0, diskBytes: 0 });
  }
  const deno = limits.denoPath ?? denoBinary();
  const home = mkdtempSync(join(tmpdir(), "run-"));
  const args = [
    "run", "--no-prompt", "--no-config", "--no-remote", "--no-npm", "--cached-only",
    "--v8-flags=--max-old-space-size=256,--max-semi-space-size=8,--disallow-code-generation-from-strings", script,
  ];
  const command = linux ? "/usr/bin/prlimit" : deno;
  const argv = linux ? [`--data=${KERNEL_DATA_LIMIT}`, `--fsize=${FILE_LIMIT}`, `--cpu=${CPU_SECONDS}`, deno, ...args] : args;
  // Windows needs SYSTEMROOT to start at all. Nothing else from the environment is passed on.
  const env = { HOME: home, DENO_DIR: home, ...(process.platform === "win32" ? { SYSTEMROOT: process.env.SYSTEMROOT ?? "" } : {}) };

  return new Promise<Finished>((resolve, reject) => {
    const started = Date.now();
    const chunks: Buffer[] = [];
    const errors: Buffer[] = [];
    let bytes = 0;
    let errorBytes = 0;
    let stop: Stop | undefined;
    const child = spawn(command, argv, { cwd: home, env, detached: linux, stdio: ["pipe", "pipe", "pipe"] });
    runners.started++;
    runners.running++;
    runners.peak = Math.max(runners.peak, runners.running);
    let counted = true;
    const uncount = () => { if (counted) { counted = false; runners.running--; } };
    const kill = (reason: Stop) => {
      if (stop) return;
      stop = reason;
      try {
        if (linux) process.kill(-(child.pid as number), "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // It has already ended.
      }
    };
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > OUTPUT_CAP) return kill("output");
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (errorBytes < ERROR_CAP) errors.push(chunk);
      errorBytes += chunk.length;
    });
    const timer = setTimeout(() => kill("time"), limits.timeMs);
    const memoryLimit = limits.memoryMb * 1024 * 1024;
    const watch = linux && child.pid !== undefined
      ? setInterval(() => { if (residentBytes(child.pid as number) > memoryLimit) kill("memory"); }, 4)
      : undefined;
    child.on("error", (error) => {
      uncount();
      clearTimeout(timer);
      if (watch) clearInterval(watch);
      rmSync(home, { recursive: true, force: true });
      reject(error);
    });
    child.on("close", (code) => {
      uncount();
      clearTimeout(timer);
      if (watch) clearInterval(watch);
      const diskBytes = folderBytes(home);
      rmSync(home, { recursive: true, force: true });
      // A heap that fills before the watchdog sees it aborts the process: that is still a memory stop.
      const aborted = Buffer.concat(errors).toString("utf8");
      if (!stop && code !== 0 && MEMORY_DEATH.test(aborted)) stop = "memory";
      resolve({ stop, code, stdout: Buffer.concat(chunks).toString("utf8"), elapsedMs: Date.now() - started, diskBytes });
    });
    // A process that ends early closes its input. That is not an error here: the reply is missing and the caller says so.
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

// What the runner may reply. Checked here, because the runner is student-influenced once it has run code.
const CODES = [
  "empty", "too_long", "bad_calls", "syntax", "imports", "promise", "unknown_name", "not_a_function",
  "input", "too_many_steps", "not_repeatable", "stopped", "language_off",
] as const satisfies readonly RefusalCode[];
const Code = z.enum(CODES);
const EditShape = z.object({
  key: z.string().max(200),
  line: z.number().int().min(0).max(100000),
  code: z.string().max(LIMITS.code + 1000),
  before: z.string().max(1000),
  after: z.string().max(1000),
  why: z.string().max(500),
});
// The signature lists every token of the code: at most about 15 characters per source character, so this bound is generous.
const PreparedShape = z.object({ signature: z.string().max(LIMITS.code * 20), edits: z.array(EditShape).max(10000) });
const OutcomeShape = z.object({
  text: z.string().max(1000),
  steps: z.number().int().min(0).max(LIMITS.steps + 1),
  late: z.boolean(),
  problem: z.object({ code: Code, message: z.string().max(500) }).optional(),
});
const RanShape = z.object({
  outcomes: z.array(z.union([z.null(), z.array(OutcomeShape).max(100)])).max(10000),
  impure: z.boolean(),
});
const TraceShape = z.array(z.array(z.object({ name: z.string().max(200), text: z.string().max(1000) })).max(LIMITS.path)).max(10000);
const ReplyShape = z.union([
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), code: Code, message: z.string().max(500) }),
]);
const SHAPE = { prepare: PreparedShape, run: RanShape, trace: TraceShape } as const;

/** The reply line for this key, or undefined. The last one wins: the runner prints it last. */
function replyFor(stdout: string, key: string): z.infer<typeof ReplyShape> | undefined {
  const prefix = `${key} `;
  const line = stdout.split("\n").filter((text) => text.startsWith(prefix)).pop();
  if (line === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line.slice(prefix.length));
  } catch {
    return undefined;
  }
  const checked = ReplyShape.safeParse(parsed);
  return checked.success ? checked.data : undefined;
}

/** Makes the executor for the given runner file. Each call is one process, which is then thrown away. */
export function createExecutor(options: { runner: string; deno?: string; memoryMb: number }): Executor {
  const run = async (request: ExecRequest): Promise<unknown> => {
    const key = randomUUID();
    const done = await spawnLimited(options.runner, `${JSON.stringify({ key, request })}\n`, {
      timeMs: TIME_MS[request.op],
      memoryMb: options.memoryMb,
      denoPath: options.deno,
      trusted: true,
    });
    if (done.refused) throw new Refusal("imports", IMPORTS_TEXT);
    if (done.stop) throw new Refusal("stopped", STOP_TEXT[done.stop]);
    const reply = replyFor(done.stdout, key);
    if (!reply) throw new Refusal("stopped", STOPPED_TEXT);
    if (!reply.ok) throw new Refusal(reply.code, reply.message);
    const checked = SHAPE[request.op].safeParse(reply.value);
    if (!checked.success) throw new Refusal("stopped", STOPPED_TEXT);
    return checked.data;
  };
  // One function, three signatures: TypeScript cannot say this for a single arrow function.
  return run as unknown as Executor;
}
