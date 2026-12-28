// Keeps import out of student code. Two layers: the parser finds import syntax in the text (literal import(), static import,
// export from, import.meta), and code made at run time goes through guardedFunction, which parses it the same way. The V8
// flag --disallow-code-generation-from-strings is set on every process, so Function, eval and the other constructors throw
// for any text, and guardedFunction (compiled with vm.Script, which the flag does not cover) is the only way to make code.
import vm from "node:vm";
import { parse, type Node } from "acorn";
import { simple } from "acorn-walk";
import { transform } from "sucrase";

export const IMPORTS_TEXT = "This code imports something. Only plain functions work here.";

/** The parser reads a module when it can, and a script otherwise. Anything it cannot read is a syntax error. */
function parseEither(text: string): Node {
  try {
    return parse(text, { ecmaVersion: "latest", sourceType: "module" });
  } catch (moduleError) {
    try {
      return parse(text, { ecmaVersion: "latest", sourceType: "script" });
    } catch {
      throw moduleError;
    }
  }
}

function importsIn(ast: Node): boolean {
  let found = false;
  const mark = () => { found = true; };
  simple(ast, {
    ImportExpression: mark,
    ImportDeclaration: mark,
    ExportAllDeclaration: mark,
    ExportNamedDeclaration: (node) => { if (node.source) mark(); },
    MetaProperty: (node) => { if (node.meta.name === "import") mark(); },
  });
  return found;
}

/** True when this JavaScript text has import syntax. Throws SyntaxError when it cannot be read. */
export function hasImportSyntax(js: string): boolean {
  return importsIn(parseEither(js));
}

/** True when this TypeScript or JavaScript program has import syntax. The types are removed first, so the parser reads what runs. */
export function programImports(text: string): boolean {
  return hasImportSyntax(transform(text, { transforms: ["typescript"] }).code);
}

/** The `Function` that the runner installs. The argument list is the same as the real one: parameters, then the body. */
export function guardedFunction(...args: unknown[]): Function {
  const parts = args.map((value) => String(value));
  const body = parts.pop() ?? "";
  const source = `(function anonymous(${parts.join(",")}\n) {\n${body}\n})`;
  const ast = parse(source, { ecmaVersion: "latest", sourceType: "script" });
  if (importsIn(ast)) throw new SyntaxError(IMPORTS_TEXT);
  return new vm.Script(source).runInThisContext() as Function;
}
