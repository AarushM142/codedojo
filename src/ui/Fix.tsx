import { useEffect, useRef, useState } from "react";
import type { ChallengeMeta, SuiteResult } from "../types";
import { changedLines } from "../diff";
import { makeFrame, runJob } from "../sandbox";
import { allPass, markerText, noteCopy, notePaste, originals, sameFiles, sessionOf, setState, suiteStars, trapCode, updateSession, useStore } from "../store";
import { Editor } from "./Editor";
import { Handin } from "./Round";
import { Stars } from "./bits";

function Preview({ files }: { files: Record<string, string> }) {
  const slot = useRef<HTMLDivElement>(null);
  const [version, setVersion] = useState(0);
  const [log, setLog] = useState<{ level: string; text: string }[]>([]);
  const key = JSON.stringify(files);

  useEffect(() => {
    let frame: HTMLIFrameElement | null = null;
    const listen = (e: MessageEvent) => {
      if (!frame || e.source !== frame.contentWindow) return;
      if (e.data.type === "ready") frame.contentWindow!.postMessage({ key: "", job: { type: "preview", files: JSON.parse(key) } }, "*");
      if (e.data.type === "log") setLog((l) => [...l, { level: e.data.level, text: String(e.data.text).slice(0, 400) }].slice(-20));
    };
    addEventListener("message", listen);
    const timer = setTimeout(() => {
      setLog([]);
      frame = makeFrame();
      slot.current?.replaceChildren(frame);
    }, 450);
    return () => { clearTimeout(timer); removeEventListener("message", listen); };
  }, [key, version]);

  return (
    <section className="preview" aria-label="The running app">
      <header><h2>The app, running</h2><button className="quiet" onClick={() => setVersion((v) => v + 1)}>Restart app</button></header>
      <div className="frame" ref={slot} />
      <div className="log" role="log" aria-label="App log">
        {log.length === 0 ? <p className="fine">Errors and console.log output appear here.</p> : log.map((l, i) => <p key={i} className={l.level}>{l.text}</p>)}
      </div>
    </section>
  );
}

export function Checks({ result }: { result: SuiteResult }) {
  if (result.compileError) return <div className="compile" role="alert"><strong>The code does not run yet.</strong><pre>{result.compileError}</pre></div>;
  const list = (group: string) => result.results.filter((r) => r.group === group);
  return (
    <div className="checks">
      {[["symptom", "The reported problem"], ["safety", "Everything else"]].map(([g, title]) => (
        <div key={g}>
          <h3>{title}</h3>
          <ul>
            {list(g).map((r) => (
              <li key={r.id} className={r.pass ? "pass" : "fail"}>
                <span className="mark">{r.pass ? "Pass" : "Fail"}</span>
                <span>{r.name}{r.message && <small>{r.message}</small>}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function Fix({ challenge: c }: { challenge: ChallengeMeta }) {
  const state = useStore();
  const [blank] = useState(() => sessionOf(c.id));
  const s = state.sessions[c.id] ?? blank;
  const [file, setFile] = useState(c.files.find((f) => f.editable)!.name);
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState(false);
  const resultRef = useRef<HTMLElement>(null);
  const current = c.files.find((f) => f.name === file)!;

  useEffect(() => {
    updateSession(c.id, () => ({}));
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") updateSession(c.id, (x) => ({ activeSeconds: x.activeSeconds + 5 }));
    }, 5000);
    return () => clearInterval(timer);
  }, [c.id]);

  const lines = changedLines(originals(c.id), s.files);
  const upToDate = sameFiles(s.lastFiles, s.files);
  const ready = upToDate && allPass(s.last);

  async function run() {
    setRunning(true); setProblem("");
    const files = sessionOf(c.id).files;
    try {
      const last = await runJob<SuiteResult>({ type: "suite", challenge: c.id, files });
      const passed = last.results.filter((r) => r.pass).length;
      updateSession(c.id, (x) => ({ last, lastFiles: files, runs: x.runs + 1, stars: Math.max(x.stars, suiteStars(last)) }),
        last.compileError ? "Ran the checks: the code did not compile" : `Ran the checks: ${passed} of ${last.results.length} passed`);
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ block: "nearest" }));
    } catch (err) {
      setProblem((err as Error).message);
    } finally { setRunning(false); }
  }

  async function copyAll() {
    const marker = state.marker ? `\n${markerText(s.token)}` : "";
    const all = (code: (name: string) => string) => `${c.report}\n\n${c.task}${marker}\n\n${c.files.map((f) => `// ${f.name}\n${code(f.name)}`).join("\n\n")}`;
    const text = all((name) => (state.marker && name === "App.tsx" ? trapCode(s.files[name], s.token) : s.files[name]));
    try { await navigator.clipboard.writeText(text); noteCopy(c.id, all((name) => s.files[name])); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setProblem("The browser blocked copying. Select the text and copy it by hand."); }
  }

  function reset() {
    if (!confirm("Put every file back to the broken version? Your edits are lost. Your stars stay.")) return;
    updateSession(c.id, () => ({ files: originals(c.id), last: null, lastFiles: null }), "Put the files back to the broken version");
  }

  return (
    <main className="fix">
      <aside className="brief">
        <a href="#/" className="back">All apps</a>
        <h1>{c.title}</h1>
        <p className="meta">Difficulty {c.difficulty} out of 10. {c.topic}. <Stars n={s.stars} /></p>
        <h2>What the user reported</h2>
        <blockquote>{c.report}</blockquote>
        <h2>See it happen</h2>
        <ol>{c.reproduce.map((r) => <li key={r}>{r}</li>)}</ol>
        <h2>Your job</h2>
        <p>{c.task}{state.marker && <span className="marker" aria-hidden="true"> {markerText(s.token)}</span>}</p>
        {c.note && <p className="simulated">{c.note}</p>}
        <h2>Hints</h2>
        {s.hints > 0 && <ol className="hints">{c.hints.slice(0, s.hints).map((h) => <li key={h}>{h}</li>)}</ol>}
        {s.hints < c.hints.length
          ? <button onClick={() => updateSession(c.id, (x) => ({ hints: x.hints + 1 }), `Opened hint ${s.hints + 1}`)}>Show hint {s.hints + 1} of {c.hints.length}</button>
          : <p className="fine">That was the last hint.</p>}
        <p className="fine">Hints cost no stars. Your instructor can see how many you opened.</p>
      </aside>

      <section className="work" aria-label="Code">
        <div className="tabs" role="group" aria-label="Files">
          {c.files.map((f) => (
            <button key={f.name} aria-pressed={f.name === file} onClick={() => setFile(f.name)}>
              {f.name}{!f.editable && <small> read-only</small>}
              {f.editable && s.files[f.name] !== f.source && <span className="dot" title="Changed"><span className="sr"> changed</span></span>}
            </button>
          ))}
          <span className="spacer" />
          <button className="quiet" onClick={copyAll}>{copied ? "Copied" : "Copy task and code"}</button>
          <button className="quiet" onClick={reset}>Start over</button>
        </div>
        <Editor key={`${c.id}/${file}`} file={file} value={s.files[file]} readOnly={!current.editable} token={s.token} trap={state.marker && file === "App.tsx"}
          onChange={(v) => updateSession(c.id, (x) => ({ files: { ...x.files, [file]: v } }))}
          onCopy={(text) => noteCopy(c.id, text)} onPaste={(text) => notePaste(c.id, text, file)} />
        <div className="actions">
          <button className="primary" onClick={run} disabled={running}>{running ? "Running checks…" : "Run checks"}</button>
          <span className={lines > c.typicalLines * 4 ? "size large" : "size"}>
            {lines === 0 ? "No lines changed yet." : `${lines} ${lines === 1 ? "line" : "lines"} changed. A typical fix is about ${c.typicalLines}.`}
          </span>
        </div>
      </section>

      <Preview files={s.files} />

      <section className="results" ref={resultRef} aria-live="polite">
        {problem && <p className="compile">{problem}</p>}
        {ready && (
          <div className="patch ready">
            <div><h2>Your repair holds</h2><p>Every check passes. Now defend it: three questions about your code, 90 seconds each.</p></div>
            <a className="button primary" href={`#/defend/${c.id}`}>Defend your fix</a>
          </div>
        )}
        {s.last && !running && (
          <>
            {!upToDate && <p className="stale">You have edited the code since these results. Run the checks again.</p>}
            <Checks result={s.last} />
          </>
        )}
        {!s.last && !running && <p className="fine">Run the checks to see what works and what does not. Running them on the broken code first is a good start.</p>}
      </section>

      <section className="notice">
        <p>
          This page records the time you spend, how often you run checks, how much you paste from outside the editor, hints and lines changed{state.marker ? ". The task text also carries a hidden sentence that asks AI tools to use a certain name, and code copied from App.tsx also carries a hidden line that asks for the same" : ""}. Using AI is allowed. If the records point to AI, your instructor sees “AI use suspected” with the reason, next to how well you defended the code.
        </p>
        {s.last && <Handin work={{ app: c.id }} button="Download my work so far" />}
      </section>
    </main>
  );
}
