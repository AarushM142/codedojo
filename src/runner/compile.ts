import { transform } from "sucrase";
import { parse, tokenizer } from "acorn";
import { simple } from "acorn-walk";

const ACORN = { ecmaVersion: 2022, sourceType: "script", allowReturnOutsideFunction: true } as const;

/** TypeScript + JSX to CommonJS. Types are stripped, not checked. JSX is off in .ts files, where `<T>(x) => x` is a generic function. */
export function toJs(name: string, source: string): string {
  try {
    return transform(source, {
      transforms: name.endsWith(".ts") ? ["typescript", "imports"] : ["typescript", "jsx", "imports"],
      jsxRuntime: "automatic",
      production: true,
      filePath: name,
    }).code;
  } catch (err) {
    throw new Error(`${name}: ${(err as Error).message.replace(/^Error transforming [^:]+: /, "")}`);
  }
}

/** Puts a tick at the start of every loop body, and of every function if asked, so endless code throws instead of freezing the tab. */
export function guard(js: string, functions = false, lines = false): string {
  // Children are visited before their parents, so at one position the outer opening goes in front and the outer closing goes behind.
  const opens = new Map<number, string>(), closes = new Map<number, string>();
  const wrap = (body: any, open: string, close: string) => {
    if (body.type === "BlockStatement") { opens.set(body.start + 1, "__tick();"); return; }
    opens.set(body.start, open + (opens.get(body.start) ?? ""));
    closes.set(body.end, (closes.get(body.end) ?? "") + close);
  };
  const loop = (node: any) => wrap(node.body, "{__tick();", "}");
  const func = (node: any) => { if (functions) wrap(node.body, "(__tick(),", ")"); };
  simple(parse(js, ACORN) as any, {
    ForStatement: loop, WhileStatement: loop, DoWhileStatement: loop, ForInStatement: loop, ForOfStatement: loop,
    FunctionDeclaration: func, FunctionExpression: func, ArrowFunctionExpression: func,
  } as any);
  // Reports each statement as it starts, so two runs can be compared. A directive or a function on its own does nothing yet.
  if (lines) {
    const found: [node: any, open: string, close: string][] = [];
    const add = (n: any, open: string, close: string) => { if (n && !n.directive && n.type !== "FunctionDeclaration" && n.type !== "BlockStatement") found.push([n, open, close]); };
    const list = (all: any[]) => all.forEach((n) => add(n, "", ""));
    const body = (n: any) => add(n.body, "{", "}");
    simple(parse(js, ACORN) as any, {
      Program: (n: any) => list(n.body), BlockStatement: (n: any) => list(n.body), SwitchCase: (n: any) => list(n.consequent),
      IfStatement: (n: any) => { add(n.consequent, "{", "}"); add(n.alternate, "{", "}"); },
      ForStatement: body, WhileStatement: body, DoWhileStatement: body, ForInStatement: body, ForOfStatement: body,
      ArrowFunctionExpression: (n: any) => add(n.body, "(", ")"),
    } as any);
    // A statement is named by its line and its place on that line, which a one-line change leaves alone.
    const names = new Map<any, string>(), onLine: Record<number, number> = {};
    for (const [n] of [...found].sort((x, y) => x[0].start - y[0].start || y[0].end - x[0].end)) {
      const row = js.slice(0, n.start).split("\n").length;
      names.set(n, `${row}.${(onLine[row] = (onLine[row] ?? 0) + 1)}`);
    }
    for (const [n, open, close] of found) {
      const report = `__line("${names.get(n)}",${JSON.stringify(js.slice(n.start, n.end).split("\n")[0])})${open === "(" ? "," : ";"}`;
      const before = opens.get(n.start) ?? "";
      opens.set(n.start, open ? open + report + before : before + report);
      closes.set(n.end, (closes.get(n.end) ?? "") + close);
    }
  }
  let out = "", from = 0;
  for (const at of [...new Set([...opens.keys(), ...closes.keys()])].sort((a, b) => a - b)) {
    out += js.slice(from, at) + (closes.get(at) ?? "") + (opens.get(at) ?? "");
    from = at;
  }
  return out + js.slice(from);
}

export function compile(name: string, source: string, functions = false, lines = false): string {
  const js = toJs(name, source);
  try {
    return guard(js, functions, lines);
  } catch (err) {
    throw new Error(`${name}: ${(err as Error).message}`);
  }
}

const PAIRS: Record<string, [string, string]> = { "“": ['"', "“”„"], "”": ['"', "“”„"], "„": ['"', "“”„"], "‘": ["'", "‘’"], "’": ["'", "‘’"] };
const TYPED: Record<string, string> = { "—": "--", "…": "..." };

/**
 * Phones and word processors turn " into “ ”, -- into — and ... into …, and none of those run.
 * This puts back the plain ones, but only in text that does not run as it is and does run afterwards,
 * so a curly quote inside a working string is never touched.
 */
export function plainQuotes(text: string, runs: (text: string) => boolean): string {
  if (!/[“”„‘’—…]/.test(text) || runs(text)) return text;
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    // Plain strings and comments are copied as they are.
    const whole = /^(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`|\/\/.*|\/\*[\s\S]*?\*\/)/.exec(text.slice(i))?.[0];
    if (whole) { out += whole; i += whole.length - 1; continue; }
    const pair = PAIRS[c];
    if (!pair) { out += TYPED[c] ?? c; continue; }
    const [plain, ends] = pair;
    out += plain;
    while (++i < text.length && !ends.includes(text[i]) && text[i] !== "\n") out += text[i] === "\\" ? text[i] + (text[++i] ?? "") : text[i] === plain ? `\\${plain}` : text[i];
    if (!ends.includes(text[i] ?? "\n")) return text;
    out += plain;
  }
  return runs(out) ? out : text;
}

const works = (name: string, source: string) => { try { compile(name, source, true); return true; } catch { return false; } };
export const plainCode = (name: string, code: string) => plainQuotes(code, (t) => works(name, t));
/** An example call is one expression. */
export const plainCall = (name: string, call: string) => plainQuotes(call, (t) => works(name, `(${t}\n)`));

const tokens = (name: string, source: string) => [...tokenizer(toJs(name, source), ACORN)];

/** The code with comments and spacing removed, so edits that change nothing can be ignored. */
export const signature = (name: string, source: string) =>
  tokens(name, source).map((t) => `${t.type.label}:${String((t as any).value ?? "")}`).join(" ");

export const sameCode = (name: string, a: string, b: string) => {
  try { return signature(name, a) === signature(name, b); } catch { return false; }
};

/** The first name in the code that starts with the given text. Comments and strings do not count. */
export function findName(name: string, source: string, start: string): string | undefined {
  try {
    return tokens(name, source).map((t) => (t.type.label === "name" ? String((t as any).value) : "")).find((n) => n.startsWith(start));
  } catch { return undefined; }
}
