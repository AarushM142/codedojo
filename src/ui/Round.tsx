import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Answered, FileMap, Question } from "../types";
import { downloadProof, proofOf } from "../proof";
import { finished, getState, holdRound, openHere, putRounds, releaseRound, roundsOf, setState, startRound, useStore, type Work } from "../store";
import { Snippet, Stars } from "./bits";

const LIMIT = 90;
const label = (q: Question, id: string) => q.options.find((o) => o.id === id)?.label ?? id;
const LEGEND = { undo: "Tick every check that would fail", change: "Tick every check that would fail", calls: "Tick every call that gives a different result", probe: "Choose one", value: "Choose one", plain: "Choose one" };

/** Saves the student's work as a file for the instructor. */
export function Handin({ work, button }: { work: Work; button: string }) {
  const state = useStore();
  return (
    <div className="handin">
      <label>Your name <input value={state.name} maxLength={60} placeholder="As your instructor knows you" onChange={(e) => setState({ name: e.target.value })} /></label>
      <button onClick={() => downloadProof(proofOf(getState(), work))}>{button}</button>
      <p className="fine">Send the file to your instructor. It holds your name, your code, your answers and the times. Nothing is uploaded from here.</p>
    </div>
  );
}

interface Props {
  work: Work;
  /** The code is frozen while the round lasts, so the answers always describe what is asked about. */
  files: FileMap;
  /** The example calls this round is about. Only for a pasted function. */
  calls?: string[];
  title: string;
  lede: string;
  stars: boolean;
  back: ReactNode;
  after?: ReactNode;
  build(asked: string[]): Promise<Question[]>;
}

export function Round({ work, files, calls, title, lede, stars, back, after, build }: Props) {
  const state = useStore();
  const [attempt, setAttempt] = useState(0);
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [started, setStarted] = useState(false);
  const [problem, setProblem] = useState("");
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [left, setLeft] = useState(LIMIT);
  const [answers, setAnswers] = useState<Answered[]>([]);
  const [checked, setChecked] = useState(false);
  const deadline = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    setQuestions(null); setProblem("");
    build(roundsOf(work).flatMap((r) => r.ids)).then((q) => live && setQuestions(q), (e) => live && setProblem(e.message));
    return () => { live = false; };
  }, [attempt]);

  const q = questions?.[at];
  const over = !!questions && at >= questions.length;
  const running = started && !!q && !checked;
  const lost = started && !over && !openHere(state);

  // Other tabs hide the code while the round lasts. Leaving this screen ends it.
  useEffect(() => {
    if (!started || over) return;
    const timer = setInterval(holdRound, 10_000);
    return () => { clearInterval(timer); releaseRound(); };
  }, [started, over]);

  function submit(timedOut: boolean) {
    if (!q || checked || lost) return;
    const right = !timedOut && picked.length === q.answer.length && picked.every((p) => q.answer.includes(p));
    const seconds = Math.max(0, Math.min(LIMIT, Math.round(LIMIT - (deadline.current - Date.now()) / 1000)));
    const next: Answered[] = [...answers, {
      id: q.id, kind: q.kind, prompt: q.prompt, file: q.file, snippet: q.snippet, chosen: picked, answer: q.answer,
      said: picked.map((p) => label(q, p)), correct: q.answer.map((p) => label(q, p)), evidence: q.evidence, right, seconds, timedOut,
    }];
    setAnswers(next); setChecked(true);
    putRounds(work, (r) => [...r.slice(0, -1), { ...r.at(-1)!, answers: next }],
      next.length === questions!.length ? `Finished the round: ${next.filter((a) => a.right).length} of ${next.length} predictions right` : undefined);
  }
  const submitRef = useRef(submit);
  submitRef.current = submit;

  useEffect(() => {
    if (!running) return;
    deadline.current = Date.now() + LIMIT * 1000;
    setLeft(LIMIT);
    heading.current?.focus();
    const timer = setInterval(() => {
      const s = Math.ceil((deadline.current - Date.now()) / 1000);
      setLeft(Math.max(0, s));
      if (s <= 0) submitRef.current(true);
    }, 200);
    return () => clearInterval(timer);
  }, [running, at, attempt]);

  /** The round is saved with its questions when it starts, so reloading to dodge a question uses them up. */
  function start() {
    if (startRound(work, { at: Date.now(), files, calls, ids: questions!.map((x) => x.id), answers: [] })) setStarted(true);
  }

  function again() {
    setAnswers([]); setAt(0); setPicked([]); setChecked(false); setStarted(false); setAttempt((a) => a + 1);
  }

  if (problem) return (
    <main className="defend">
      <h1>{roundsOf(work).length ? "No new round" : "The questions could not be made"}</h1>
      <p role="alert">{problem}</p>
      {finished(roundsOf(work)).length > 0 && <Handin work={work} button="Download my defence" />}
      <div className="buttons">{back}</div>
    </main>
  );
  if (lost) return (
    <main className="defend"><h1>This round has ended</h1><p>The page was left during the round, so its questions are used up.</p><div className="buttons"><button className="primary" onClick={again}>Take a new round</button>{back}</div></main>
  );

  if (over) {
    const right = answers.filter((a) => a.right).length, perfect = right === answers.length, n = roundsOf(work).length;
    return (
      <main className="defend">
        <div className={perfect ? "patch outcome whole" : "patch outcome"}>
          {stars && <Stars n={perfect ? 3 : 2} big />}
          <h1>{perfect ? "Defended" : `You predicted ${right} of ${answers.length}`}{n > 1 ? `, on round ${n}` : ""}</h1>
          <p>{perfect ? "Your code did exactly what you said it would." : "Some of it surprised you. Read what happened, look at your code again, then take a new round with different questions."}</p>
        </div>
        <ol className="review">
          {answers.map((a, i) => (
            <li key={i} className={a.right ? "pass" : "fail"}>
              <span className="mark">{a.right ? "Right" : a.timedOut ? "Out of time" : "Missed"}</span>
              <span>{a.prompt}<small>Took {a.seconds} {a.seconds === 1 ? "second" : "seconds"}. The run gave: {a.correct.join("; ")}</small></span>
            </li>
          ))}
        </ol>
        {after}
        <h2>Hand it in</h2>
        <p>Your instructor sees every round you started. The first one you finished decides the verdict.</p>
        <Handin work={work} button="Download my defence" />
        <div className="buttons">
          {!perfect && <button className="primary" onClick={again}>Take a new round</button>}
          {back}
          <a className="button" href="#/">All practice apps</a>
        </div>
      </main>
    );
  }

  if (!started || !q) return (
    <main className="defend">
      <h1>{title}</h1>
      <p className="lede">{lede}</p>
      <p>The right answers come from running your code, including copies of it with one thing changed. Nobody wrote them in advance. Leaving part-way uses up the questions, and your other tabs hide the code until you finish.</p>
      <div className="buttons">
        <button className="primary" disabled={!questions} onClick={start}>{questions ? "Start the clock" : "Running your code to find the answers…"}</button>
        {back}
      </div>
    </main>
  );

  const last = answers.at(-1);
  return (
    <main className="defend">
      <div className="progress">
        <span>Question {at + 1} of {questions!.length}</span>
        <span className={left <= 15 && !checked ? "clock low" : "clock"} role="timer">{checked ? "Clock stopped" : `${left} seconds left`}</span>
      </div>
      <div className="stitch-timer" aria-hidden="true"><i style={{ width: `${(left / LIMIT) * 100}%` }} /></div>
      <h1 ref={heading} tabIndex={-1}>{q.prompt}</h1>
      {q.snippet.length > 0 && <Snippet lines={q.snippet} file={q.file} />}
      <fieldset disabled={checked}>
        <legend>{LEGEND[q.kind]}</legend>
        {q.options.map((o) => {
          const on = picked.includes(o.id), truth = checked && q.answer.includes(o.id);
          return (
            <label key={o.id} className={`option${on ? " on" : ""}${truth ? " truth" : ""}${checked && on && !truth ? " wrong" : ""}`}>
              <input type={q.mode === "multi" ? "checkbox" : "radio"} name={q.id} checked={on}
                onChange={() => setPicked(q.mode === "single" || o.id === "none" ? (on ? [] : [o.id]) : on ? picked.filter((p) => p !== o.id) : [...picked.filter((p) => p !== "none"), o.id])} />
              <span className={["value", "plain", "calls"].includes(q.kind) ? "code" : undefined}>{o.label}</span>
              {truth && <b>{q.kind === "calls" ? "Changes" : q.mode === "multi" && o.id !== "none" ? "Fails" : "This happened"}</b>}
              {checked && on && !truth && <b>Did not happen</b>}
            </label>
          );
        })}
      </fieldset>
      {!checked && (
        <div className="buttons">
          <button className="primary" disabled={!picked.length} onClick={() => submit(false)}>Lock in my prediction</button>
          <button className="quiet" onClick={again}>Leave this round</button>
        </div>
      )}
      {checked && last && (
        <div className={last.right ? "patch reveal whole" : "patch reveal"} role="status">
          <h2>{last.right ? "You called it" : last.timedOut ? "Time ran out" : "Not what happened"}</h2>
          <ul>{q.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
          {q.why && <><h3>Why</h3>{q.why.map((w) => <p key={w}>{w}</p>)}</>}
          <button className="primary" onClick={() => { setAt(at + 1); setPicked([]); setChecked(false); }}>{at + 1 < questions!.length ? "Next question" : "See the result"}</button>
        </div>
      )}
    </main>
  );
}
