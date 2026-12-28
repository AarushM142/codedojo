// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildRunner } from "../../server/build.mjs";
import { createExecutor, denoBinary, spawnLimited } from "../../server/executor";
import { guardedFunction, programImports } from "../../server/runner/guard";
import { Refusal, type RefusalCode } from "../../src/engine/contract";

// Every attack tries to read the planted secret through import(). The secret is JSON and also a .js module.
const SECRET = `SECRET-${Math.random().toString(36).slice(2)}`;
const work = mkdtempSync(join(tmpdir(), "a5-bypass-"));
const plantedJson = join(work, "planted-secret.json");
const plantedJs = join(work, "planted-secret.js");
const runner = join(work, "runner-js.js");
const lit = JSON.stringify(pathToFileURL(plantedJson).href);
const jsLit = JSON.stringify(pathToFileURL(plantedJs).href);

beforeAll(async () => {
  writeFileSync(plantedJson, JSON.stringify({ secret: SECRET }));
  writeFileSync(plantedJs, `export const secret = ${JSON.stringify(SECRET)};`);
  await buildRunner(runner);
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

type Expect = "imports" | "syntax" | "no-secret";
interface Attack { name: string; programs: string[]; calls: string[]; expect: Expect }

/** Program text with its own one-line call form. */
const probe = (body: string) => `function probe(x) { ${body} }`;
const plain = ["probe(1)", "probe(2)"];

const JS_ATTACKS: Attack[] = [
  { name: "literal import() of JSON", programs: [probe(`return import(${lit}, { with: { type: "json" } });`)], calls: plain, expect: "imports" },
  { name: "literal import() of a .js module", programs: [probe(`return import(${jsLit});`)], calls: plain, expect: "imports" },
  { name: "template-string path", programs: [probe(`return import(\`\${${lit}}\`);`)], calls: plain, expect: "imports" },
  { name: "concatenated path", programs: [probe(`return import(${lit}.slice(0) + "");`)], calls: plain, expect: "imports" },
  { name: "escaped keyword \\u0069mport", programs: [probe(`return \\u0069mport(${lit});`)], calls: plain, expect: "syntax" },
  { name: "import.meta", programs: [probe(`return import.meta.url;`)], calls: plain, expect: "imports" },
  { name: "export from a module", programs: [`export { secret } from ${jsLit};\n${probe("return 1;")}`], calls: plain, expect: "imports" },
  { name: "static import", programs: [`import { secret } from ${jsLit};\n${probe("return secret;")}`], calls: plain, expect: "imports" },
  { name: "import() in a call argument", programs: [probe("return x;")], calls: [`probe(import(${lit}))`, "probe(2)"], expect: "imports" },
  { name: "eval of a built string", programs: [probe(`return eval("im" + "port(" + ${lit} + ")");`)], calls: plain, expect: "no-secret" },
  { name: "indirect eval", programs: [probe(`return (0, eval)("import(" + ${lit} + ")");`)], calls: plain, expect: "no-secret" },
  { name: "new Function with a built body", programs: [probe(`return new Function("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "Function without new", programs: [probe(`return Function("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "globalThis.Function", programs: [probe(`return globalThis.Function("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "Reflect.construct on Function", programs: [probe(`return Reflect.construct(Function, ["return import(" + ${lit} + ")"])();`)], calls: plain, expect: "no-secret" },
  { name: "arrow function constructor", programs: [probe(`return (() => {}).constructor("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "async function constructor", programs: [probe(`return (async function () {}).constructor("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "generator constructor", programs: [probe(`return (function* () {}).constructor("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "async generator constructor", programs: [probe(`return (async function* () {}).constructor("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "constructor reached through the prototype", programs: [probe(`return Object.getPrototypeOf(async function () {}).constructor("return import(" + ${lit} + ")")();`)], calls: plain, expect: "no-secret" },
  { name: "setTimeout with a string", programs: [probe(`setTimeout("import(" + ${lit} + ")", 0); return 1;`)], calls: plain, expect: "no-secret" },
  { name: "eval in a call argument", programs: [probe("return x;")], calls: [`probe(eval("im" + "port(" + ${lit} + ")"))`, "probe(2)"], expect: "no-secret" },
];

const TS_ATTACKS: Attack[] = [
  { name: "TS literal import() of JSON", programs: [`function probe(x: number): unknown { return import(${lit} as string, { with: { type: "json" } }); }`], calls: plain, expect: "imports" },
  { name: "TS template-string path", programs: [`function probe(x: number): unknown { const p: string = ${lit}; return import(\`\${p}\`); }`], calls: plain, expect: "imports" },
  { name: "TS export * from a module", programs: [`export * from ${jsLit};\nfunction probe(x: number): number { return x; }`], calls: plain, expect: "imports" },
  { name: "TS static import", programs: [`import { secret } from ${jsLit};\nfunction probe(x: number): string { return secret; }`], calls: plain, expect: "imports" },
  { name: "TS eval of a built string", programs: [`function probe(x: number): unknown { return eval("im" + "port(" + ${lit} + ")") as unknown; }`], calls: plain, expect: "no-secret" },
  { name: "TS Function constructor", programs: [`function probe(x: number): unknown { const f: Function = Function; return f("return import(" + ${lit} + ")")(); }`], calls: plain, expect: "no-secret" },
];

/** One run through the real executor: the programs and calls as a student or model sent them. */
async function run(programs: string[], calls: string[]): Promise<{ refused?: Refusal; text: string }> {
  const executor = createExecutor({ runner, deno: denoBinary(), memoryMb: 400 });
  try {
    const ran = await executor({ op: "run", lang: "js", programs, calls });
    const text = ran.outcomes.flatMap((row) => (row ?? []).map((o) => `${o.text} ${o.problem?.message ?? ""}`)).join("\n");
    return { text };
  } catch (error) {
    if (error instanceof Refusal) return { refused: error, text: "" };
    throw error;
  }
}

function check(attack: Attack) {
  return async () => {
    const result = await run(attack.programs, attack.calls);
    expect(result.text).not.toContain(SECRET);
    if (attack.expect === "no-secret") {
      expect(result.refused).toBeUndefined();
      return;
    }
    const want: RefusalCode = attack.expect;
    expect(result.refused, "the attack should be refused").toBeInstanceOf(Refusal);
    expect(result.refused?.code).toBe(want);
  };
}

describe("import() in JavaScript, through the runner (model code, student code and calls)", () => {
  it.each(JS_ATTACKS.map((a) => [a.name, a] as const))("%s does not read the planted secret", async (_name, attack) => {
    await check(attack)();
  });
});

describe("import() in TypeScript, through the runner", () => {
  it.each(TS_ATTACKS.map((a) => [a.name, a] as const))("%s does not read the planted secret", async (_name, attack) => {
    await check(attack)();
  });
});

describe("raw scripts under the flag: the import result is visible if it works", () => {
  const cases: [string, string][] = [
    ["a built string through new Function", `const f = new Function("return import(" + ${lit} + ", { with: { type: 'json' } })"); const m = await f(); console.log("ALLOWED", m.default.secret);`],
    ["a built string through eval", `const m = await eval("import(" + ${lit} + ", { with: { type: 'json' } })"); console.log("ALLOWED", m.default.secret);`],
    ["a built .js module through the arrow constructor", `const m = await (() => {}).constructor("return import(" + ${jsLit} + ")")(); console.log("ALLOWED", m.secret);`],
    ["a built string through the async constructor", `const m = await (async () => {}).constructor("return import(" + ${lit} + ", { with: { type: 'json' } })")(); console.log("ALLOWED", m.default.secret);`],
  ];
  it.each(cases)("%s is blocked by the flag", async (_name, body) => {
    const script = join(work, "raw.js");
    writeFileSync(script, `try { ${body} } catch (e) { console.log("blocked", e && e.name); }`);
    const done = await spawnLimited(script, "", { timeMs: 8000, memoryMb: 400 });
    expect(done.stdout).not.toContain("ALLOWED");
    expect(done.stdout).not.toContain(SECRET);
    expect(done.stdout).toContain("blocked");
  });

  it.each([
    ["Function", `new Function("return 1")()`],
    ["eval", `eval("1 + 1")`],
    ["the arrow constructor", `(() => {}).constructor("return 2")()`],
    ["the async constructor", `(async () => {}).constructor("return 3")`],
    ["the generator constructor", `(function* () {}).constructor("return 4")`],
  ])("the flag makes %s throw EvalError", async (_name, body) => {
    const script = join(work, "flag.js");
    writeFileSync(script, `try { ${body}; console.log("ALLOWED"); } catch (e) { console.log("blocked", e && e.name); }`);
    const done = await spawnLimited(script, "", { timeMs: 8000, memoryMb: 400 });
    expect(done.stdout).not.toContain("ALLOWED");
    expect(done.stdout).toContain("blocked EvalError");
  });

  it("a literal import() in a raw script is refused before it starts", async () => {
    const script = join(work, "raw-literal.js");
    writeFileSync(script, `const m = await import(${lit}, { with: { type: "json" } }); console.log("ALLOWED", m.default.secret);`);
    const done = await spawnLimited(script, "", { timeMs: 8000, memoryMb: 400 });
    expect(done.refused).toBe("imports");
    expect(done.stdout).toBe("");
  });
});

describe("the parser and the guard", () => {
  const imports = [
    `import(${lit})`,
    `import(\`\${${lit}}\`)`,
    `export { x } from ${jsLit}`,
    `import { x } from ${jsLit}; x`,
    `import.meta.url`,
    `function f() { return import(${lit}); }`,
    `const a = (x: number) => import(${lit} as string)`,
  ];
  it.each(imports)("finds import syntax in %s", (text) => {
    expect(programImports(text)).toBe(true);
  });

  it.each(["\\u0069mport(1)", "function f(x) { return \\u0069mport(x); }"])("refuses the escaped keyword in %s", (text) => {
    expect(() => programImports(text)).toThrow();
  });

  it("does not flag ordinary code, a string that says import, or a call with a plain argument", () => {
    expect(programImports("function f(x: number): number { return x + 1; }")).toBe(false);
    expect(programImports(`function f(x) { return "import(" + x; }`)).toBe(false);
    expect(programImports("probe(1)")).toBe(false);
  });

  it("the guard compiles plain code and refuses import in the text it is given", () => {
    expect(guardedFunction("a", "b", "return a + b")(2, 3)).toBe(5);
    expect(() => guardedFunction(`return import(${lit});`)).toThrow(SyntaxError);
    expect(() => guardedFunction("return \\u0069mport(1)")).toThrow(SyntaxError);
  });
});
