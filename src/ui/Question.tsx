import { useEffect, useRef, type ReactNode } from "react";
import type { PublicQuestion } from "../engine/public";
import { Snippet } from "./bits";

const LEGEND = { undo: "Tick every check that would fail", change: "Tick every check that would fail", calls: "Tick every call that gives a different result", probe: "Choose one", value: "Choose one", plain: "Choose one" };

/** src/ui/Question.tsx: one question, and its reveal once locked. It holds no timer, no storage and no network. */
export interface QuestionViewProps {
  question: PublicQuestion; index: number; size: number; secondsLeft: number;
  picked: string[]; onPick(ids: string[]): void;
  onLock(): void; onNext(): void; onLeave(): void;
  /** null until the answer is locked. */
  reveal: { answer: string[]; right: boolean; timedOut: boolean; evidence: string[]; why: string[] } | null;
  /** An answer is on its way, so the controls are off. */
  sending?: boolean;
  /** For example "Connection lost. Trying again." */
  notice?: ReactNode;
}

const LIMIT = 90;

export function Question({ question: q, index, size, secondsLeft, picked, onPick, onLock, onNext, onLeave, reveal, sending, notice }: QuestionViewProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  // A new question takes the focus, so a keyboard user hears what it asks.
  useEffect(() => { heading.current?.focus(); }, [q.id]);

  const checked = !!reveal;
  const choose = (id: string) => {
    const on = picked.includes(id);
    onPick(q.mode === "single" || id === "none" ? (on ? [] : [id]) : on ? picked.filter((p) => p !== id) : [...picked.filter((p) => p !== "none"), id]);
  };

  return (
    <main className="defend">
      <div className="progress">
        <span>Question {index + 1} of {size}</span>
        <span className={secondsLeft <= 15 && !checked ? "clock low" : "clock"} role="timer">{checked ? "Clock stopped" : `${secondsLeft} seconds left`}</span>
      </div>
      <div className="stitch-timer" aria-hidden="true"><i style={{ width: `${(secondsLeft / LIMIT) * 100}%` }} /></div>
      {notice}
      <h1 ref={heading} tabIndex={-1}>{q.prompt}</h1>
      {q.snippet.length > 0 && <Snippet lines={q.snippet} file={q.file} />}
      <fieldset disabled={checked || sending}>
        <legend>{LEGEND[q.kind]}</legend>
        {q.options.map((o) => {
          const on = picked.includes(o.id), truth = !!reveal && reveal.answer.includes(o.id);
          return (
            <label key={o.id} className={`option${on ? " on" : ""}${truth ? " truth" : ""}${checked && on && !truth ? " wrong" : ""}`}>
              <input type={q.mode === "multi" ? "checkbox" : "radio"} name={q.id} checked={on} onChange={() => choose(o.id)} />
              <span className={["value", "plain", "calls"].includes(q.kind) ? "code" : undefined}>{o.label}</span>
              {truth && <b>{q.kind === "calls" ? "Changes" : q.mode === "multi" && o.id !== "none" ? "Fails" : "This happened"}</b>}
              {checked && on && !truth && <b>Did not happen</b>}
            </label>
          );
        })}
      </fieldset>
      {!checked && (
        <div className="buttons">
          <button className="primary" disabled={!picked.length || sending} onClick={onLock}>Lock in my prediction</button>
          <button className="quiet" onClick={onLeave}>Leave this round</button>
        </div>
      )}
      {reveal && (
        <div className={reveal.right ? "patch reveal whole" : "patch reveal"} role="status">
          <h2>{reveal.right ? "You called it" : reveal.timedOut ? "Time ran out" : "Not what happened"}</h2>
          <ul>{reveal.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
          {reveal.why.length > 0 && <><h3>Why</h3>{reveal.why.map((w) => <p key={w}>{w}</p>)}</>}
          <button className="primary" onClick={onNext}>{index + 1 < size ? "Next question" : "See the result"}</button>
        </div>
      )}
    </main>
  );
}
