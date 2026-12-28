import { useCallback, useEffect, useRef, useState } from "react";
import { call, ApiFailure } from "../client";
import type { RoundView } from "../api";
import { Question } from "../../ui/Question";
import "./round.css";

const RETRY_SECONDS = [1, 2, 4];
/** Retries after the first three come every 5 seconds. */
const retryIn = (attempt: number) => (RETRY_SECONDS[attempt] ?? 5) * 1000;

/** A call that is repeated when the connection drops. Repeating it is safe: the server returns what it stored first. */
type Pending = { kind: "open"; index: number } | { kind: "answer"; index: number; chosen: string[] | null };

/** True when the server already has what the call would have done, so it must not be sent again. */
function applied(pending: Pending, server: RoundView): boolean {
  if (pending.kind === "answer") return server.locked.some((a) => a.index === pending.index);
  return server.current > pending.index || (server.status === "asking" && server.current === pending.index);
}

/** The round on one page, `#/class/:assignmentId` after the code is handed in. The clock is the server's `secondsLeft`, counted down here. */
export default function RoundPage({ token, initial }: { token: string; initial: RoundView }) {
  const [view, setView] = useState<RoundView>(initial);
  const [picked, setPicked] = useState<string[]>([]);
  const [seconds, setSeconds] = useState(initial.asking?.secondsLeft ?? 0);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState(false);
  const [back, setBack] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // The last answer is shown first, and the result follows on "See the result".
  const [seeResult, setSeeResult] = useState(false);
  const deadline = useRef(0);
  const alive = useRef(true);
  const busyNow = useRef(false);
  const reconnectRef = useRef<(pending: Pending, attempt: number) => void>(() => undefined);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const begin = useCallback(() => {
    busyNow.current = true;
    setBusy(true);
    setProblem(null);
  }, []);

  const done = useCallback((next: RoundView, reconnected: boolean) => {
    busyNow.current = false;
    setBusy(false);
    setLost(false);
    setBack(reconnected);
    setPicked([]);
    setView(next);
  }, []);

  const fail = useCallback((error: unknown) => {
    busyNow.current = false;
    setBusy(false);
    setProblem(error instanceof ApiFailure ? error.message : "Something went wrong. Try again.");
  }, []);

  /** Sends the open or answer call. A dropped connection starts the reconnect steps. */
  const send = useCallback((pending: Pending, reconnected: boolean, attempt: number) => {
    if (!alive.current) return;
    const path = `/rounds/${view.id}/questions/${pending.index}`;
    const sent = pending.kind === "open"
      ? call<RoundView>("POST", `${path}/open`, { token })
      : call<RoundView>("POST", `${path}/answer`, { token, body: { chosen: pending.chosen } });
    sent.then((next) => {
      if (alive.current) done(next, reconnected);
    }, (error: unknown) => {
      if (!alive.current) return;
      if (error instanceof ApiFailure && error.status === null) {
        setLost(true);
        setBack(false);
        window.setTimeout(() => reconnectRef.current(pending, attempt + 1), retryIn(attempt));
        return;
      }
      fail(error);
    });
  }, [view.id, token, done, fail]);

  /** After a dropped connection: read the round first and show what the server has, then send the call only if it is still needed. */
  const reconnect = useCallback((pending: Pending, attempt: number) => {
    if (!alive.current) return;
    call<RoundView>("GET", `/rounds/${view.id}`, { token }).then((server) => {
      if (!alive.current) return;
      if (applied(pending, server)) {
        done(server, true);
        return;
      }
      setView(server);
      send(pending, true, attempt);
    }, (error: unknown) => {
      if (!alive.current) return;
      if (error instanceof ApiFailure && error.status === null) {
        setLost(true);
        window.setTimeout(() => reconnectRef.current(pending, attempt + 1), retryIn(attempt));
        return;
      }
      fail(error);
    });
  }, [view.id, token, done, fail, send]);
  reconnectRef.current = reconnect;

  const run = useCallback((pending: Pending) => {
    begin();
    setBack(false);
    send(pending, false, 0);
  }, [begin, send]);

  // The clock counts down from the server's time left. When it runs out, the answer is sent with no choice, and the server stores it as out of time.
  useEffect(() => {
    if (!view.asking) return;
    deadline.current = Date.now() + view.asking.secondsLeft * 1000;
    setSeconds(view.asking.secondsLeft);
    const index = view.current;
    const tick = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setSeconds(left);
      if (left <= 0) {
        window.clearInterval(tick);
        if (!busyNow.current) {
          begin();
          send({ kind: "answer", index, chosen: null }, false, 0);
        }
      }
    }, 200);
    return () => window.clearInterval(tick);
  }, [view, begin, send]);

  const short = view.short ? <p className="fine">Your code is short, so this round has 2 questions.</p> : null;
  const problemBox = problem ? <div className="compile" role="alert">{problem}</div> : null;

  if (view.status === "finished" && seeResult) {
    const right = view.locked.filter((a) => a.right).length;
    return (
      <main className="defend round">
        <h1>Round finished.</h1>
        <p>You got {right} of {view.size} right.</p>
        <p>Your instructor can see your result.</p>
      </main>
    );
  }
  if (view.status === "left") {
    return (
      <main className="defend round">
        <h1>This round has ended.</h1>
        <p>A newer round was started. Hand in your code again to start a new one.</p>
      </main>
    );
  }

  if (view.status === "ready") {
    return (
      <main className="defend round">
        {short}
        <p className="lede">Your round is ready. The clock starts when you press the button.</p>
        <div className="buttons">
          <button className="primary" disabled={busy} onClick={() => run({ kind: "open", index: 0 })}>Start the clock</button>
        </div>
        {busy && <p role="status">Loading the next question...</p>}
        {problemBox}
      </main>
    );
  }

  const notice = lost
    ? <div className="compile" role="alert">Connection lost. Your answer is safe and will not be counted twice. Trying again...</div>
    : back ? <p role="status">Connected again.</p> : null;

  if (view.status === "asking" && view.asking) {
    return (
      <>
        <Question
          question={view.asking.question} index={view.current} size={view.size} secondsLeft={seconds}
          picked={picked} onPick={setPicked}
          onLock={() => run({ kind: "answer", index: view.current, chosen: picked })}
          onNext={() => undefined}
          onLeave={() => { window.location.hash = "#/class"; }}
          reveal={null} sending={busy}
          notice={<>{view.current === 0 && short}{notice}</>}
        />
        {problemBox}
      </>
    );
  }

  // revealed, or finished but not yet read: the last answer is shown, then the next question or the result is asked for.
  const last = view.locked[view.locked.length - 1];
  if (!last) return <main className="defend round"><h1>This round could not be shown.</h1></main>;
  return (
    <>
      <Question
        question={last.question} index={last.index} size={view.size} secondsLeft={0}
        picked={last.chosen} onPick={() => undefined}
        onLock={() => undefined}
        onNext={() => (view.status === "finished" ? setSeeResult(true) : run({ kind: "open", index: view.current + 1 }))}
        onLeave={() => { window.location.hash = "#/class"; }}
        reveal={{ answer: last.answer, right: last.right, timedOut: last.timedOut, evidence: last.evidence, why: last.why }}
        sending={busy} notice={notice}
      />
      {busy && <p role="status">Loading the next question...</p>}
      {problemBox}
    </>
  );
}
