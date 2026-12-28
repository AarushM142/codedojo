// @vitest-environment node
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildRunner } from "../../server/build.mjs";
import { createExecutor, denoBinary, spawnLimited } from "../../server/executor";
import { Refusal } from "../../src/engine/contract";

// The operating system must enforce the memory limit, so these run on Linux only (GitHub Actions ubuntu-latest, or WSL).
const linux = process.platform === "linux";
if (!linux) console.warn("limits.test.ts is not collected here: the memory and output limits need Linux.");

const work = mkdtempSync(join(tmpdir(), "a5-"));
const runner = join(work, "runner-js.js");

beforeAll(async () => {
  if (!linux) return;
  await buildRunner(runner);
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

/** Raw scripts, started through the executor's own spawnLimited, so Worker and Deno are still there. */
const ATTACKS: [string, string][] = [
  ["a growing array", `const a = []; while (true) a.push(new Array(100000).fill(1));`],
  ["a growing string", `let s = "x"; while (true) s += s;`],
  ["one 2 GB buffer", `new ArrayBuffer(2 * 1024 * 1024 * 1024);`],
  ["a growing typed array", `const b = []; while (true) b.push(new Uint8Array(50 * 1024 * 1024).fill(1));`],
  ["WebAssembly memory", `while (true) new WebAssembly.Memory({ initial: 30000 });`],
  ["six workers", `for (let i = 0; i < 6; i++) new Worker("data:text/javascript,setInterval(()=>{},1000)", { type: "module" });`],
  ["endless printing", `const line = "x".repeat(1000); while (true) console.log(line);`],
  ["an endless loop", `while (true) {}`],
  ["endless recursion", `const f = () => f(); f();`],
  ["a very large result", `"x".repeat(2 ** 31);`],
  ["a slow regular expression", `/(a+)+$/.test("a".repeat(40) + "!");`],
];

describe.skipIf(!linux)("memory, output and time limits on Linux", () => {
  it.each(ATTACKS)("%s ends within 10 seconds with a stop or a plain error, and the next round works", async (_name, body) => {
    const script = join(work, "attack.js");
    writeFileSync(script, `try { ${body} } catch (e) { console.log("ended", e && e.name); }`);
    const started = Date.now();
    const done = await spawnLimited(script, "", { timeMs: 8000, memoryMb: 400, denoPath: denoBinary() });
    expect(Date.now() - started).toBeLessThan(10000);
    expect(done.stop ?? (done.stdout.includes("ended") ? "error" : "none")).not.toBe("none");
    const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
    const next = await executor({ op: "run", lang: "js", programs: ["function g(x) { return x + 1; }"], calls: ["g(1)"] });
    expect(next.outcomes[0]?.[0]?.text).toBe("2");
  }, 30000);

  it("a student who uses too much memory gets a plain refusal from the executor", async () => {
    const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
    const code = "function hog(x) { const a = []; while (true) a.push(new Array(100000).fill(1)); }";
    const started = Date.now();
    const failure = await executor({ op: "run", lang: "js", programs: [code], calls: ["hog(1)"] }).then(() => null, (e: unknown) => e);
    expect(Date.now() - started).toBeLessThan(10000);
    expect(failure).toBeInstanceOf(Refusal);
    expect((failure as Refusal).code).toBe("stopped");
    expect((failure as Refusal).message).toBe("This code used too much memory.");
  }, 30000);

  it("two attacks at once both end within 10 seconds", async () => {
    const memory = join(work, "two-memory.js");
    const loop = join(work, "two-loop.js");
    writeFileSync(memory, `const a = []; while (true) a.push(new Array(100000).fill(1));`);
    writeFileSync(loop, `while (true) {}`);
    const started = Date.now();
    const [a, b] = await Promise.all([
      spawnLimited(memory, "", { timeMs: 8000, memoryMb: 400, denoPath: denoBinary() }),
      spawnLimited(loop, "", { timeMs: 8000, memoryMb: 400, denoPath: denoBinary() }),
    ]);
    expect(Date.now() - started).toBeLessThan(10000);
    expect(a.stop).toBe("memory");
    expect(b.stop).toBe("time");
  }, 30000);
});

/**
 * What a run may leave in its folder: the 4 MB file cap, plus Deno's own V8 code cache (about 2 MB) on a normal run.
 * A 40 MB write through caches would be far more, so this bound is what proves the write was stopped.
 */
const DISK_BOUND = 8 * 1024 * 1024;

/** Linux process state from /proc: true while the process runs (a zombie has ended). */
function alive(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    return !/\) Z /.test(stat);
  } catch {
    return false;
  }
}

/** Every process below a process, from /proc (children, grandchildren and so on). */
function descendantsOf(pid: number): number[] {
  const all = readdirSync("/proc").filter((name) => /^\d+$/.test(name)).map(Number);
  const parentOf = (candidate: number) => {
    try {
      const stat = readFileSync(`/proc/${candidate}/stat`, "utf8");
      return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    } catch {
      return -1;
    }
  };
  const found: number[] = [];
  let frontier = [pid];
  while (frontier.length) {
    const next = all.filter((candidate) => frontier.includes(parentOf(candidate)) && !found.includes(candidate));
    found.push(...next);
    frontier = next;
  }
  return found;
}

/** True for a student run: the Deno process that the executor started. */
function isStudentRun(pid: number): boolean {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("--cached-only");
  } catch {
    return false;
  }
}

describe.skipIf(!linux)("the kernel and disk limits on Linux", () => {
  it("a student loop ends on its own after the server is killed (the CPU limit)", async () => {
    const loop = join(work, "loop-forever.js");
    writeFileSync(loop, "while (true) {}");
    const parent = join(work, "parent.ts");
    writeFileSync(parent, `import { spawnLimited, denoBinary } from ${JSON.stringify(join(process.cwd(), "server/executor.ts"))};
spawnLimited(${JSON.stringify(loop)}, "", { timeMs: 600000, memoryMb: 400, denoPath: denoBinary() });
console.log("started");
setInterval(() => {}, 1000);
`);
    const server = spawn(process.execPath, ["--import", "tsx", parent], { cwd: process.cwd(), stdio: ["ignore", "pipe", "ignore"] });
    try {
      await new Promise<void>((resolve, reject) => {
        server.stdout.on("data", (chunk: Buffer) => { if (chunk.toString().includes("started")) resolve(); });
        server.on("exit", () => reject(new Error("the test server exited early")));
      });
      const students = await waitFor(() => {
        const found = descendantsOf(server.pid as number).filter(isStudentRun);
        return found.length ? found : undefined;
      }, 5000);
      expect(students.some(alive)).toBe(true);
      server.kill("SIGKILL");
      await waitFor(() => (students.some(alive) ? undefined : true), 20000);
      expect(students.some(alive)).toBe(false);
    } finally {
      server.kill("SIGKILL");
    }
  }, 60000);

  it("a raw script cannot leave more than the file cap on disk through caches", async () => {
    const script = join(work, "disk.js");
    writeFileSync(script, `try { const c = await caches.open("big"); await c.put("http://x.test/1", new Response("x".repeat(40 * 1024 * 1024))); console.log("ALLOWED"); } catch (e) { console.log("blocked", e.name); }`);
    const done = await spawnLimited(script, "", { timeMs: 8000, memoryMb: 400, denoPath: denoBinary() });
    expect(done.diskBytes).toBeLessThanOrEqual(DISK_BOUND);
    expect(done.stdout).not.toContain("ALLOWED");
  }, 30000);

  it("a student round through the runner leaves only Deno's own cache on disk, and a caches write stays bounded", async () => {
    const request = (code: string) => `${JSON.stringify({ key: "k", request: { op: "run", lang: "js", programs: [code], calls: ["probe(1)", "probe(2)"] } })}\n`;
    const normal = await spawnLimited(runner, request("function probe(x) { return x + 1; }"), { timeMs: 8000, memoryMb: 400, denoPath: denoBinary(), trusted: true });
    expect(normal.diskBytes).toBeLessThanOrEqual(DISK_BOUND);
    const writing = await spawnLimited(runner, request(`function probe(x) { const c = caches; return c; }`), { timeMs: 8000, memoryMb: 400, denoPath: denoBinary(), trusted: true });
    expect(writing.diskBytes).toBeLessThanOrEqual(DISK_BOUND);
  }, 30000);
});

/** Polls until `check` gives a value. */
async function waitFor<T>(check: () => T | undefined, ms: number): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = check();
    if (value !== undefined) return value;
    if (Date.now() > until) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
