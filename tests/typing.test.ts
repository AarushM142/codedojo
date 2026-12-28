import { describe, expect, it } from "vitest";
import { plainCall, plainCode } from "../src/runner/compile";

const code = (text: string) => plainCode("code.ts", text), call = (text: string) => plainCall("code.ts", text);

describe("code typed on a phone or tablet", () => {
  it("makes curly quotes around text plain", () => {
    expect(call("shout(“hi”, ‘there’)")).toBe(`shout("hi", 'there')`);
    expect(code("function f(n) {\n  return n > 1 ? “many” : “one”;\n}")).toBe('function f(n) {\n  return n > 1 ? "many" : "one";\n}');
  });
  it("puts back -- and ... outside text", () => {
    expect(code("function f(n) {\n  n—;\n  return Math.max(…[n, 0]);\n}")).toBe("function f(n) {\n  n--;\n  return Math.max(...[n, 0]);\n}");
  });
  it("leaves code that already runs exactly as it is", () => {
    for (const text of ['say("it’s — “fine”…")', "say(`“a”`)", "say('‘')"]) expect(call(text)).toBe(text);
  });
  it("keeps curly marks inside plain text when it repairs the rest", () => {
    expect(call('say("it’s", “ok”)')).toBe('say("it’s", "ok")');
    expect(code("// it’s fine\nconst a = “b”;")).toBe('// it’s fine\nconst a = "b";');
  });
  it("escapes a plain quote that was inside curly ones", () => {
    expect(call("say(“a \"b\" c”)")).toBe('say("a \\"b\\" c")');
  });
  it("changes nothing when that would not make it run", () => {
    for (const text of ["say(“hi)", "say(“hi”", "‘it’s’"]) expect(call(text)).toBe(text);
  });
});
