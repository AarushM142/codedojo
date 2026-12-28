// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
