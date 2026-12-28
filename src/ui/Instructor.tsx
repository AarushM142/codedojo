import { Fragment, useState } from "react";
import { actionOf, byUrgency, MAX_BYTES, needsTalk, ownRows, parseProof, recheck, sampleProofs, sampleRows, saveFile, type Row } from "../proof";
import { BIG_PASTE, markerText, score, setState, useStore, VERDICTS } from "../store";
import type { Answered } from "../types";
import { csvText } from "../csv";
import { Viva } from "./Viva";
import type { Sheet } from "./contract";

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const rounds = (r: Row) => (r.first ? `${r.facts.first} of 3` : "Not finished");
const SOURCE = { browser: "Done in this browser", sample: "Made-up sample", checked: "Re-checked here", mismatch: "Does not match" };

/** One printed page for a student: the questions they missed in their first finished round. */
function sheetOf(r: Row): Sheet {
  const first = r.first;
  return {
    key: r.id, name: r.proof.name || "No name given", tag: r.proof.sample ? "Sample" : undefined,
    work: r.proof.title, label: r.verdict.label, action: actionOf(r), notes: [...r.facts.signals, ...r.problems],
    score: first ? `First round: ${first.answers.filter((a) => a.right).length} of ${first.answers.length} right` : "",
    missed: (first?.answers ?? []).flatMap((a, i) => a.right ? [] : [{
      n: i + 1, prompt: a.prompt, file: a.file, snippet: a.snippet,
      said: a.timedOut ? "Ran out of time" : a.said.join("; "), happened: a.correct.join("; "),
    }]),
  };
}

function csv(rows: Row[]) {
  const head = ["Student", "Verdict", "Do next", "Work", "First round", "Latest round", "Check", "AI signals", "Problems", "Minutes", "Check runs", "Hints", "Largest outside paste", "Lines changed", "Rounds left early"];
  const body = rows.map((r) => [r.proof.name, r.verdict.label, actionOf(r), r.proof.title, rounds(r), r.latest ? `${score({ ...r.latest, ids: [] })} of 3 on round ${r.latest.n}` : "", SOURCE[r.source],
    r.facts.signals.join("; ") || "No AI signal recorded", r.problems.join("; "), r.proof.minutes.toFixed(1), r.proof.runs, r.proof.hints, r.proof.paste, r.lines, r.proof.left]);
  saveFile("code-dojo-class.csv", csvText([head, ...body]), "text/csv");
}

// Kept while the page is open, never stored: it is other people's work.
let imported: Row[] = [];
let refused: string[] = [];

function Answers({ title, answers }: { title: string; answers: Answered[] }) {
  return (
    <section><h3>{title}</h3><ul>{answers.map((a, i) => (
      <li key={i}>{a.right ? "Right" : a.timedOut ? "Out of time" : "Missed"}, {a.seconds} s: {a.prompt}{!a.right && <small>Said: {a.said.join("; ") || "nothing"}. Happened: {a.correct.join("; ")}</small>}</li>
    ))}</ul></section>
  );
}

export function Instructor() {
  const state = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [sheets, setSheets] = useState<string[] | null>(null);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [over, setOver] = useState(false);
  const rows = [...imported, ...ownRows(state), ...(state.showSample ? sampleRows : [])].sort(byUrgency);
  const talk = rows.filter(needsTalk);

  async function read(files: { name: string; size: number; text(): Promise<string> }[]) {
    if (!files.length || progress) return;
    let done = 0, next = 0;
    refused = []; setProgress([0, files.length]);
    // The files take the place of the samples, so the two are never mixed up.
    setState({ showSample: false });
    const worker = async () => {
      while (next < files.length) {
        const f = files[next++];
        try {
          if (f.size > MAX_BYTES) throw new Error("the file is too large");
          const row = await recheck(parseProof(await f.text()));
          // The same file dropped twice is one student, not two.
          const copy = JSON.stringify(row.proof);
          imported = [...imported.filter((r) => JSON.stringify(r.proof) !== copy), { ...row, id: `file ${Date.now()} ${next} ${f.name}` }];
        } catch (e) { refused = [...refused, `${f.name}: ${(e as Error).message}`]; }
        setProgress([++done, files.length]);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    setProgress(null);
  }

  if (sheets) return <Viva sheets={rows.filter((r) => sheets.includes(r.id)).map(sheetOf)} back={() => setSheets(null)} />;

  return (
    <main className="instructor">
      <p className="simulated">Instructor demo: no login in this prototype. Anyone who opens this page sees it.</p>
      <h1>Who to talk to</h1>
      <p className="lede">Worst verdict first. {rows.length > 0 && <strong>{talk.length} of {rows.length} need a conversation.</strong>}</p>

      <div className="toolbar">
        <label className={over ? "drop over" : "drop"}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); read([...e.dataTransfer.files]); }}>
          <input type="file" multiple accept=".json,application/json" disabled={!!progress} onChange={(e) => { read([...e.target.files!]); e.target.value = ""; }} />
          <span><b>Drop the class’s defence files here</b>, or choose them. This browser runs every student’s code again and marks the answers itself.</span>
        </label>
        <div className="buttons">
          <button disabled={!talk.length} onClick={() => setSheets(talk.map((r) => r.id))}>Viva sheets ({talk.length})</button>
          <button onClick={() => csv(rows)} disabled={!rows.length}>Download as CSV</button>
        </div>
      </div>
      {progress && <p role="status"><progress value={progress[0]} max={progress[1]} /> Running the code of student {Math.min(progress[0] + 1, progress[1])} of {progress[1]}</p>}
      {refused.length > 0 && <div className="compile" role="alert"><strong>{refused.length} {refused.length === 1 ? "file was" : "files were"} not read</strong><ul>{refused.map((r) => <li key={r}>{r}</li>)}</ul></div>}

      {rows.length === 0 ? <p>No work here yet. Drop files above, or open an app and run its checks.</p> : (
        <div className="scroll" tabIndex={0} role="region" aria-label="Class table">
          <table>
            <thead><tr><th>Student</th><th>Verdict</th><th>Do next</th><th>Work</th><th>First round</th><th>Check</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const shown = open === r.id, latest = r.latest && score({ ...r.latest, ids: [] });
                return (
                  <Fragment key={r.id}>
                    <tr className={r.proof.sample ? "sample" : ""}>
                      <td>{r.proof.name || "No name given"}{r.proof.sample && <span className="tag">Sample</span>}</td>
                      <td>
                        <button className={`verdict ${r.verdict.tone}`} aria-expanded={shown} onClick={() => setOpen(shown ? null : r.id)}>{r.verdict.label}</button>
                        {r.facts.signals.map((s) => <small key={s}>{s}</small>)}
                      </td>
                      <td>{actionOf(r)}</td>
                      <td>{r.proof.title}</td>
                      <td>{rounds(r)}{r.latest && <small>{latest} of 3 on round {r.latest.n}</small>}{r.proof.left > 0 && <small>Left {r.proof.left} {r.proof.left === 1 ? "round" : "rounds"} early</small>}</td>
                      <td><span className={r.source === "mismatch" ? "bad" : ""}>{SOURCE[r.source]}</span></td>
                    </tr>
                    {shown && (
                      <tr className="detail"><td colSpan={6}>
                        <div>
                          <section>
                            <h3>What was seen</h3>
                            <ul>
                              {r.problems.map((p) => <li key={p} className="bad">{p}</li>)}
                              {r.facts.signals.length ? r.facts.signals.map((s) => <li key={s}>{s}</li>) : <li>No AI signal recorded{!r.proof.challenge && ". Pasting is the normal way in here, so it is not counted"}</li>}
                              {r.proof.challenge && <li>{r.facts.passes ? "The code passes every check" : "The code does not pass every check"}</li>}
                              {r.proof.challenge && <li>{r.proof.minutes < 1 ? "Under a minute" : `About ${Math.round(r.proof.minutes)} minutes`}, {r.proof.runs} check {r.proof.runs === 1 ? "run" : "runs"}, {r.proof.hints} {r.proof.hints === 1 ? "hint" : "hints"}, {r.lines} {r.lines === 1 ? "line" : "lines"} changed</li>}
                            </ul>
                            <button onClick={() => setSheets([r.id])}>Viva sheet</button>
                          </section>
                          {r.first && <Answers title={`First finished round (round ${r.first.n})`} answers={r.first.answers} />}
                          {r.latest && <Answers title={`Latest round (round ${r.latest.n})`} answers={r.latest.answers} />}
                          {r.events.length > 0 && <section><h3>Timeline</h3><ul className="timeline">{r.events.slice(-14).map((e, i) => <li key={i}><time>{time(e.at)}</time> {e.text}</li>)}</ul></section>}
                        </div>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <section className="settings">
        <h2>Sample class</h2>
        <p>Rows tagged Sample are made-up students. Their files were made with this app, so the code and the right answers are real. The choices, times and counts are invented.</p>
        <label><input type="checkbox" checked={state.showSample} onChange={(e) => setState({ showSample: e.target.checked })} /> Show sample rows</label>
        <div className="buttons"><button disabled={!!progress} onClick={() => read(sampleProofs.map((p) => { const t = JSON.stringify(p); return { name: p.name, size: t.length, text: async () => t }; }))}>Import the sample class as files</button></div>

        <h2>How the verdict is decided</h2>
        <table className="rules">
          <tbody>{VERDICTS.map((v) => <tr key={v.order}><td>{v.label}</td><td>{RULES[v.order]}</td></tr>)}</tbody>
        </table>
        <p>The first round a student finishes decides. A better score later is shown, but does not change the verdict.</p>

        <h2>What counts as a sign of AI use</h2>
        <p>One paste of {BIG_PASTE} characters or more from outside the editor, or a name that only the hidden sentence asks for. Both are looked for only in the practice apps, not in a pasted function or an assignment link. AI is allowed, so the sign is not misconduct. Someone who wrote the code in another editor also pastes. The defence shows whether they understand it.</p>
        <p>AI output that was typed in by hand leaves no sign. An AI can also be asked the prediction questions.</p>

        <h2>What a file can and cannot prove</h2>
        <p>The code and answers are run again here. Names, times, paste sizes and the choice of questions come from the student’s file and can be forged. Use the verdicts to decide whom to talk to, not to set a grade.</p>

        <h2>Hidden sentence</h2>
        <label><input type="checkbox" checked={state.marker} onChange={(e) => setState({ marker: e.target.checked })} /> Put a hidden sentence in the practice task text</label>
        <p className="fine">For example: “{markerText("safe_q7k2_")}” The name is different for every student. Some AI tools follow it and some ignore it, and a careful student will spot it. Code copied from App.tsx also carries a hidden comment line with the same request, and a paste back into the editor removes it. Students are told it is there. Screen readers skip it.</p>
      </section>
    </main>
  );
}

const RULES: Record<number, string> = {
  1: "A sign of AI use, and 0 or 1 of 3 right", 2: "No sign, and 0 or 1 of 3 right", 3: "A sign, the code passes, no finished round", 4: "A sign, 2 of 3 right",
  5: "A sign, 3 of 3 right", 6: "No sign, 2 of 3 right", 7: "No sign, 3 of 3 right", 8: "Anything else",
};
