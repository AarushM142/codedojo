import { useState } from "react";
import type { Question } from "../types";
import { makeRound, reasonText } from "../engine/core";
import { browserExecutor } from "../engine/browser";
import { samples } from "../samples";
import { hash } from "../seed";
import { plainCall, plainCode, signature } from "../runner/compile";
import { getState, mutate, useStore, type AnyWork } from "../store";
import { Editor } from "./Editor";
import { Round } from "./Round";

const FILE = "code.ts";
export interface Assignment { title: string; instructions: string; calls: string[] }
const MAX_LINK = 6000;

export function encodeAssignment(a: Assignment): string {
  const bytes = new TextEncoder().encode(JSON.stringify([a.title, a.instructions, ...a.calls]));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** A link can come from anyone, so anything that is not plain text of a sensible size is refused. */
export function decodeAssignment(link: string): Assignment | null {
  if (link.length > MAX_LINK) return null;
  try {
    const bytes = Uint8Array.from(atob(link.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const parts = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!Array.isArray(parts) || parts.some((p) => typeof p !== "string")) return null;
    const [title, instructions, ...calls] = parts as string[];
    if (!title?.trim() || title.length > 100 || instructions.length > 1000 || calls.length < 2 || calls.length > 5 || calls.some((c) => !c.trim() || c.length > 200)) return null;
    return { title, instructions, calls };
  } catch { return null; }
}

const split = (text: string) => text.split("\n").map((l) => l.trim().replace(/;$/, "")).filter(Boolean);

export function Any({ link }: { link?: string }) {
  const given = link ? decodeAssignment(link) : null;
  const key = given ? `set ${hash(link!)}` : "own";
  const draft = useStore().drafts[key] ?? { code: "", calls: given ? given.calls.join("\n") : "" };
  const [going, setGoing] = useState<{ work: string; code: string; calls: string[] } | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const save = (next: Partial<typeof draft>) => { setProblem(""); mutate((s) => ({ drafts: { ...s.drafts, [key]: { ...draft, ...s.drafts[key], ...next } } })); };
  const ask = async (code: string, calls: string[], asked: string[]): Promise<Question[]> => {
    const r = await makeRound(browserExecutor, { lang: "js", code, calls }, asked);
    if (r.kind === "full") return r.questions;
    // A short round is no round on the practice pages, so it gets the same reason as none.
    throw new Error(reasonText(r.kind === "none" ? r.reason : asked.length ? "used_up" : "too_simple", { calls: calls.length, fixedCalls: !!given }));
  };

  if (link && !given) return (
    <main className="defend"><h1>This assignment link does not work</h1><p>It is damaged, too long, or was not made here. Ask your instructor to send it again.</p><a className="button primary" href="#/any">Defend a function of your own</a></main>
  );

  async function go() {
    const typed = draft.code.replace(/\s+$/, ""), code = plainCode(FILE, typed), calls = (given?.calls ?? split(draft.calls)).map((c) => plainCall(FILE, c));
    // What is shown is what runs, so the straightened text goes back into the boxes.
    if (code !== typed) save({ code });
    if (!given && calls.join("\n") !== split(draft.calls).join("\n")) save({ calls: calls.join("\n") });
    // Rounds on one assignment, or on one function of your own, belong together. That way the first round stays the first.
    setBusy(true); setProblem("");
    try {
      if (!code.trim()) throw new Error("Paste a function first.");
      const work = given ? key : `own ${hash(signature(FILE, code))}`;
      const old = getState().any[work];
      if (!old?.rounds.length) await ask(code, calls, []);
      // Words inside comments are not names, and a function's name says more than a variable's.
      const bare = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      const title = given?.title ?? (/(?:function\b\s*\*?|class\b)\s*([\w$]+)/.exec(bare) ?? /(?:const|let|var)\s+([\w$]+)/.exec(bare))?.[1] ?? "A function";
      mutate((s) => {
        const now: AnyWork = { title, calls, files: { [FILE]: code }, rounds: s.any[work]?.rounds ?? [] };
        return { any: { ...s.any, [work]: now } };
      });
      setGoing({ work, code, calls });
    } catch (e) { setProblem((e as Error).message); } finally { setBusy(false); }
  }

  if (going) return (
    <Round work={{ any: going.work }} files={{ [FILE]: going.code }} calls={going.calls} stars={false} title="Defend your function"
      lede="Three questions about the code you pasted. You have 90 seconds for each. Say what will happen, then see what does."
      build={(asked) => ask(going.code, going.calls, asked)}
      back={<button onClick={() => setGoing(null)}>Back to the code</button>} />
  );

  return (
    <main className="any">
      <h1>{given ? given.title : "Defend any function"}</h1>
      <p className="lede">{given ? "Paste your answer, then defend it." : "Paste a function. We change one line, you predict what happens, and your own code marks the answer."}</p>
      {given ? given.instructions && <blockquote className="instructions">{given.instructions}</blockquote> : (
        <div className="pick" role="group" aria-label="Sample functions">
          <span>Nothing to hand? Use a sample:</span>
          {samples.map((s) => <button key={s.name} onClick={() => save({ code: s.code, calls: s.calls.join("\n") })}>{s.name}</button>)}
        </div>
      )}
      <div className="anyform">
        <section aria-labelledby="code">
          <h2 id="code">The code</h2>
          <div className="work"><Editor file={FILE} value={draft.code} readOnly={false} onChange={(code) => save({ code })} /></div>
          <p className="fine">JavaScript or TypeScript. Functions that take values and return an answer work. Pages, network calls, promises and imports do not.</p>
        </section>
        <section aria-labelledby="calls">
          <h2 id="calls">Example calls</h2>
          {given ? <ol className="calls">{given.calls.map((c) => <li key={c}><code>{c}</code></li>)}</ol> : (
            <>
              <textarea aria-labelledby="calls" rows={6} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" value={draft.calls} placeholder={"add(2, 3)\nadd(-1, 1)"} onChange={(e) => save({ calls: e.target.value })} />
              <p className="fine">Two to five, one on each line. Calls that reach different parts of the code make better questions.</p>
            </>
          )}
          <button className="primary" onClick={go} disabled={busy || !draft.code.trim()}>{busy ? "Running your code…" : "Ask me three questions"}</button>
          {problem && <p className="compile" role="alert">{problem}</p>}
          <p className="fine">We check whether you can predict the code, not whether it answers the assignment correctly.</p>
        </section>
      </div>
      {!given && <SetAssignment calls={split(draft.calls).map((c) => plainCall(FILE, c))} />}
    </main>
  );
}

function SetAssignment({ calls }: { calls: string[] }) {
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [copied, setCopied] = useState(false);
  const code = encodeAssignment({ title, instructions, calls });
  const ready = !!decodeAssignment(code);
  const url = `${location.href.split("#")[0]}#/any/${code}`;
  return (
    <details className="set">
      <summary>For instructors: turn these calls into an assignment link</summary>
      <p>Students open the link, paste their own answer and defend it. The link holds the title, the instructions and the example calls above. It holds nothing about a person, and nothing is stored on a server.</p>
      <label>Title <input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder="Lab 4: binary search" /></label>
      <label>Instructions <textarea rows={3} maxLength={1000} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Write binarySearch(list, target). Return the position, or -1." /></label>
      {ready ? (
        <div className="buttons">
          <button onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the link below can be copied by hand */ } }}>{copied ? "Copied" : "Copy assignment link"}</button>
          <a className="link" href={url}>Open it as a student</a>
        </div>
      ) : <p className="fine">Add a title and two to five example calls to get the link.</p>}
    </details>
  );
}
