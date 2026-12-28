// The runner. It is started as its own process with no permissions, reads one request from standard input, does it with the
// JavaScript pack, and writes one reply line: the key, a space, and the reply as JSON. Anything else it prints is ignored.
import { Refusal, type ExecRequest } from "../../src/engine/contract";
import { jsPack } from "../../src/engine/js/pack";
import { guardedFunction, IMPORTS_TEXT, programImports } from "./guard";

interface DenoHost {
  stdin: { readable: ReadableStream<Uint8Array> };
  stdout: { write(bytes: Uint8Array): Promise<number> };
  exit(code?: number): never;
}

const host = (globalThis as unknown as { Deno: DenoHost }).Deno;
// Copies made before any student code runs, so changing these in the student's code cannot change the reply.
const stringify = JSON.stringify;
const parse = JSON.parse;
const encode = new TextEncoder();
const writeStdout = host.stdout.write.bind(host.stdout);

// Code made at run time goes through guardedFunction. The V8 flag makes every other way of making code from text throw.
Object.defineProperty(globalThis, "Function", { value: guardedFunction, writable: false, configurable: false });

// Student code runs in this same process, so the things it could use to reach the outside are removed first.
// Storage that writes to disk (caches, localStorage, sessionStorage, indexedDB) is removed too.
for (const name of ["Deno", "process", "Worker", "prompt", "alert", "confirm", "caches", "localStorage", "sessionStorage", "indexedDB"]) {
  Reflect.deleteProperty(globalThis, name);
}
for (const name of Object.keys(console)) (console as unknown as Record<string, unknown>)[name] = () => {};

/** Every program and every call of the request, as the student wrote them. */
function sourcesOf(request: ExecRequest): string[] {
  return request.op === "prepare" ? [request.code, ...request.calls] : [...request.programs, ...request.calls];
}

async function does(request: ExecRequest): Promise<unknown> {
  if (request.lang !== "js") throw new Refusal("language_off", "Python is not ready yet.");
  for (const text of sourcesOf(request)) {
    let imports: boolean;
    try {
      imports = programImports(text);
    } catch (error) {
      throw new Refusal("syntax", error instanceof Error ? error.message : "This code has a syntax error.");
    }
    if (imports) throw new Refusal("imports", IMPORTS_TEXT);
  }
  if (request.op === "prepare") return jsPack.prepare(request.code, request.calls);
  if (request.op === "run") return jsPack.run(request.programs, request.calls);
  return jsPack.trace(request.programs, request.calls, request.spots);
}

const input = await new Response(host.stdin.readable).text();
const { key, request } = parse(input) as { key: string; request: ExecRequest };

let reply: unknown;
try {
  reply = { ok: true, value: await does(request) };
} catch (error) {
  reply = error instanceof Refusal
    ? { ok: false, code: error.code, message: error.message }
    : { ok: false, code: "stopped", message: "This code was stopped before it could be checked." };
}
await writeStdout(encode.encode(`${key} ${stringify(reply)}\n`));
// A program may have set a timer. The reply is out, so the process ends now rather than when the timers stop.
host.exit(0);
