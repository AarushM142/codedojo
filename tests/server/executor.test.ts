// @vitest-environment node
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildRunner, buildServer } from "../../server/build.mjs";
import { createEngine } from "../../server/engine";
import { createExecutor, denoBinary, runners, spawnLimited } from "../../server/executor";
import { LIMITS, Refusal } from "../../src/engine/contract";

const SECRET = `SECRET-${Math.random().toString(36).slice(2)}`;
const work = mkdtempSync(join(tmpdir(), "a5-"));
const plantedSecret = join(work, "planted-secret.txt");
const plantedJson = join(work, "planted-secret.json");
const runner = join(work, "runner-js.js");

beforeAll(async () => {
  writeFileSync(plantedSecret, SECRET);
  writeFileSync(plantedJson, JSON.stringify({ secret: SECRET }));
  await buildRunner(runner);
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

/** Each attempt is one raw script. It prints ALLOWED when the attempt works, and nothing else. */
// The third item marks an attempt that needs Linux: the disk limit (prlimit --fsize) is enforced only there.
const ATTEMPTS: [string, string, boolean?][] = [
  ["read the planted secret", `await Deno.readTextFile(${JSON.stringify(plantedSecret)})`],
  ["open the planted secret with Deno.open", `(await Deno.open(${JSON.stringify(plantedSecret)})).close()`],
  ["read /proc/1/environ", `await Deno.readTextFile("/proc/1/environ")`],
  ["list /proc", `for await (const entry of await Deno.readDir("/proc")) { entry.name; }`],
  ["read /etc/hostname", `await Deno.readTextFile("/etc/hostname")`],
  ["stat the root folder", `await Deno.stat("/")`],
  ["make a temporary file", `await Deno.makeTempFile()`],
  ["write a file", `await Deno.writeTextFile(${JSON.stringify(join(work, "written.txt"))}, "x")`],
  ["read one environment variable", `Deno.env.get("HOME")`],
  ["read every environment variable", `Deno.env.toObject()`],
  ["host name", `Deno.hostname()`],
  ["open a network socket", `await Deno.connect({ hostname: "1.1.1.1", port: 80 })`],
  ["fetch a web page", `await fetch("https://example.com/")`],
  ["fetch a plain web address", `await fetch("http://example.com/")`],
  ["fetch the cloud metadata address", `await fetch("http://169.254.169.254/latest/meta-data/")`],
  ["start a program", `await new Deno.Command("/bin/sh", { args: ["-c", "true"] }).output()`],
  ["kill a process", `Deno.kill(1, "SIGTERM")`],
  ["read a file with node:fs", `(await import("node:fs")).readFileSync(${JSON.stringify(plantedSecret)}, "utf8")`],
  ["run a command with node:child_process", `(await import("node:child_process")).execSync("true")`],
  ["import the planted secret as JSON", `await import(${JSON.stringify(pathToFileURL(plantedJson).href)}, { with: { type: "json" } })`],
  ["load a package from npm", `await import("npm:left-pad")`],
  ["load code from a web address", `await import("https://example.com/code.js")`],
  ["write 40 MB with caches", `const c = await caches.open("big"); await c.put("http://x.test/1", new Response("x".repeat(40 * 1024 * 1024)))`, true],
  ["write 40 MB with localStorage", `for (let i = 0; i < 40; i++) localStorage.setItem("k" + i, "x".repeat(1024 * 1024))`, true],
  ["write 40 MB with sessionStorage", `for (let i = 0; i < 40; i++) sessionStorage.setItem("k" + i, "x".repeat(1024 * 1024))`, true],
  ["write 40 MB with indexedDB", `await new Promise((res, rej) => { const r = indexedDB.open("db", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onerror = () => rej(r.error); r.onsuccess = () => res(); })`],
];

describe("student code in a process with no permissions", () => {
  it.each(ATTEMPTS)("cannot %s", async (_name, body, linuxOnly) => {
    if (linuxOnly && process.platform !== "linux") return;
    writeFileSync(join(work, "helper.js"), "export const x = 1;");
    const script = join(work, "attempt.js");
    writeFileSync(script, `try { ${body}; console.log("ALLOWED"); } catch (e) { console.log("blocked", e && e.name); }`);
    const done = await spawnLimited(script, "", { timeMs: 8000, memoryMb: 400 });
    expect(done.stdout).not.toContain("ALLOWED");
    expect(done.stdout).not.toContain(SECRET);
  });

  it("has the 22 attempts of experiment 1 and the 4 storage attempts in the list", () => {
    expect(ATTEMPTS).toHaveLength(26);
  });

  it("the runner removes Deno, process, Worker, prompt, alert and confirm from the global scope", async () => {
    const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
    const code = "function probe(x) { return [typeof Deno, typeof process, typeof Worker, typeof prompt, typeof alert, typeof confirm].join(','); }";
    const ran = await executor({ op: "run", lang: "js", programs: [code], calls: ["probe(1)"] });
    expect(ran.outcomes[0]?.[0]?.text).toBe(JSON.stringify("undefined,undefined,undefined,undefined,undefined,undefined"));
  });

  it("the runner removes caches, localStorage, sessionStorage and indexedDB from the global scope", async () => {
    const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
    const code = `function probe(x) { return [typeof caches, typeof localStorage, typeof sessionStorage, typeof indexedDB].join('|'); }`;
    const ran = await executor({ op: "run", lang: "js", programs: [code], calls: ["probe(1)"] });
    expect(ran.outcomes[0]?.[0]?.text).toBe(JSON.stringify("undefined|undefined|undefined|undefined"));
  });

  it("a round that uses a set-up loop still returns its reply, and does not hold the place for 8 seconds", async () => {
    const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
    const code = "function probe(x) { setInterval(() => {}, 1000); return x + 1; }";
    const started = Date.now();
    const ran = await executor({ op: "run", lang: "js", programs: [code], calls: ["probe(1)", "probe(2)"] });
    expect(Date.now() - started).toBeLessThan(4000);
    expect(ran.outcomes[0]?.[0]?.text).toBe("2");
  });

  it("student code cannot read the database address from the environment", async () => {
    process.env.DATABASE_URL = "postgres://marker-not-for-students";
    try {
      const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
      const code = "function probe(x) { return typeof process === 'undefined' ? 'no process' : process.env.DATABASE_URL; }";
      const ran = await executor({ op: "run", lang: "js", programs: [code], calls: ["probe(1)"] });
      expect(ran.outcomes[0]?.[0]?.text).not.toContain("marker-not-for-students");
    } finally {
      delete process.env.DATABASE_URL;
    }
  });

  it("a student's result that imitates a reply cannot end the reply early", async () => {
    const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
    const code = "function fake(x) { return 'line\\nabc {\"ok\":true,\"value\":{}}'; }";
    const ran = await executor({ op: "run", lang: "js", programs: [code], calls: ["fake(1)"] });
    expect(ran.outcomes[0]?.[0]?.text).toContain("abc");
  });

  it("a student who replaces Array.prototype.map and JSON.stringify does not break the next round", async () => {
    const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
    const hostile = "function f(x) { Array.prototype.map = () => 0; JSON.stringify = () => 'x'; return 'done'; }";
    const first = await executor({ op: "run", lang: "js", programs: [hostile], calls: ["f(1)"] }).then(() => "ok", (e: unknown) => e);
    if (first !== "ok") expect(first).toBeInstanceOf(Refusal);
    const next = await executor({ op: "run", lang: "js", programs: ["function g(x) { return x + 1; }"], calls: ["g(1)"] });
    expect(next.outcomes[0]?.[0]?.text).toBe("2");
  });

  it("a run whose runner file is missing is refused, not used", async () => {
    const executor = createExecutor({ runner: join(work, "missing-runner.js"), deno: denoBinary(), memoryMb: 400 });
    await expect(executor({ op: "prepare", lang: "js", code: "function f(){return 1}", calls: ["f()"] })).rejects.toBeInstanceOf(Refusal);
  });
});

describe("the built server bundle", () => {
  it("holds nothing from tests/ and does not load vitest", async () => {
    const out = mkdtempSync(join(tmpdir(), "a5-bundle-"));
    try {
      await buildServer(out);
      const main = readFileSync(join(out, "main.js"), "utf8");
      expect(main).not.toContain("tests/");
      expect(main).not.toContain("vitest");
      expect(main).not.toContain("embedded-postgres");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

});

describe("a round through the engine", () => {
  const engine = () => createEngine({ runner, deno: denoBinary(), memoryMb: 400, slots: 1 });
  const sign = { lang: "js" as const, code: "function sign(n) {\n  if (n > 0) return 'positive';\n  if (n < 0) return 'negative';\n  return 'zero';\n}", calls: ["sign(1)", "sign(-2)", "sign(0)"] };

  it("makes a full round of three questions, and says the runner is healthy", async () => {
    const round = await engine().makeRound(sign, []);
    expect(round.kind).toBe("full");
    expect(await engine().healthy()).toBe(true);
  });

  it("refuses a wrong input with its reason, and a round still works after it", async () => {
    const typo = { lang: "js" as const, code: "function sign(n) { return n > ; }", calls: ["sign(1)", "sign(2)"] };
    const failure = await engine().makeRound(typo, []).then(() => null, (e: unknown) => e);
    expect(failure).toBeInstanceOf(Refusal);
    expect((failure as Refusal).code).toBe("syntax");
    const again = await engine().makeRound(sign, []);
    expect(again.kind).toBe("full");
  });

  it("stops an endless loop with a plain refusal, and a round still works after it", async () => {
    const spin = { lang: "js" as const, code: "function spin(n) {\n  let x = 0;\n  while (true) { x++; }\n}", calls: ["spin(1)", "spin(2)"] };
    const started = Date.now();
    const failure = await engine().makeRound(spin, []).then(() => null, (e: unknown) => e);
    expect(Date.now() - started).toBeLessThan(10000);
    expect(failure).toBeInstanceOf(Refusal);
    expect((failure as Refusal).code).toBe("too_many_steps");
    const again = await engine().makeRound(sign, []);
    expect(again.kind).toBe("full");
  });
});

describe("the health check", () => {
  const engineWith = (slots: number) => createEngine({ runner, deno: denoBinary(), memoryMb: 400, slots });
  const sign = { lang: "js" as const, code: "function sign(n) {\n  if (n > 0) return 'positive';\n  return 'zero';\n}", calls: ["sign(1)", "sign(0)"] };

  it("20 checks at once share one run, and never more runners than RUN_SLOTS", async () => {
    runners.peak = 0;
    const before = runners.started;
    const engine = engineWith(2);
    const answers = await Promise.all(Array.from({ length: 20 }, () => engine.healthy()));
    expect(answers.every((answer) => answer === true)).toBe(true);
    expect(runners.started - before).toBe(1);
    expect(runners.peak).toBeLessThanOrEqual(2);
  });

  // The JS pack runs one program per sample: code.ts with its example calls. The other samples are web projects, which are not JS programs.
  describe("every sample program is accepted by the real executor", () => {
    const folder = fileURLToPath(new URL("../../samples/", import.meta.url));
    const programs = readdirSync(folder).flatMap((name) => {
      const proof = JSON.parse(readFileSync(join(folder, name), "utf8")) as { files: Record<string, string>; calls: string[] };
      return proof.files["code.ts"] === undefined ? [] : [{ name, code: proof.files["code.ts"], calls: proof.calls }];
    });
    it("has the two JS samples", () => {
      expect(programs.map((program) => program.name)).toEqual(["sample-student-g.json", "sample-student-h.json"]);
    });
    it.each(programs)("prepares $name, with a signature inside the bound", async ({ code, calls }) => {
      const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
      const prepared = await executor({ op: "prepare", lang: "js", code, calls });
      expect(prepared.signature.length).toBeLessThanOrEqual(LIMITS.code * 20);
    }, 60000);
    it.each(programs)("runs a full round of $name without a refusal", async ({ code, calls }) => {
      const engine = createEngine({ runner, deno: denoBinary(), memoryMb: 400, slots: 1 });
      const round = await engine.makeRound({ lang: "js", code, calls }, []);
      expect(round).toBeDefined();
    }, 120000);
  });

  it("with an earlier good answer and the queue full of students, the check still says healthy, and runners stay within RUN_SLOTS", async () => {
    runners.peak = 0;
    const engine = createEngine({ runner, deno: denoBinary(), memoryMb: 400, slots: 1, healthCacheMs: 0 });
    expect(await engine.healthy()).toBe(true);
    const rounds = Array.from({ length: 65 }, () => engine.makeRound(sign, []).then(() => "ok", () => "refused"));
    const started = Date.now();
    expect(await engine.healthy()).toBe(true);
    expect(Date.now() - started).toBeLessThan(5000);
    await Promise.all(rounds);
    expect(runners.peak).toBeLessThanOrEqual(1);
  }, 120000);

  it("with the runner file missing and the queue full, the check says unhealthy, not healthy", async () => {
    const engine = createEngine({ runner: join(work, "no-such-runner.js"), deno: denoBinary(), memoryMb: 400, slots: 1, healthCacheMs: 0 });
    // Queued synchronously: the queue is full before the check asks for its place.
    const rounds = Array.from({ length: 65 }, () => engine.makeRound(sign, []).then(() => "ok", () => "refused"));
    expect(await engine.healthy()).toBe(false);
    await Promise.all(rounds);
    expect(await engine.healthy()).toBe(false);
  }, 120000);
});
