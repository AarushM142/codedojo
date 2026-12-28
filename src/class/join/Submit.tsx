import { useCallback, useEffect, useRef, useState } from "react";
import { call, ApiFailure } from "../client";
import type { Me, RoundView, StudentAssignment, Submitted } from "../api";
import type { PageProps } from "../index";
import { Editor } from "../../ui/Editor";
import { currentClass } from "./student";
import RoundPage from "./RoundPage";
import "./round.css";

const UNKNOWN = "Something went wrong. Try again.";
// The server does not say whether the code is not valid or was stopped, so one sentence covers both, and the engine's own text is not shown.
const CODE_UNUSABLE = "Your code could not be run. Check it for a missing bracket, comma or quote, or a typo, then hand it in again.";
const RETRY_SECONDS = [1, 2, 4];
const retryIn = (attempt: number) => (RETRY_SECONDS[attempt] ?? 5) * 1000;

type Load =
  | { state: "loading" }
  | { state: "ready"; assignment: StudentAssignment }
  | { state: "signin" }
  | { state: "missing" }
  | { state: "error" };

type Phase =
  | { state: "editing" }
  | { state: "sending"; lost: boolean }
  | { state: "round"; round: RoundView }
  | { state: "none"; message: string }
  | { state: "refused"; message: string };

/** The student's assignment, `#/class/:assignmentId`: the code is handed in here, and the round runs on the same page. */
export default function Submit({ segments }: PageProps) {
  const id = segments[1] ?? "";
  const token = currentClass()?.token;
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [code, setCode] = useState("");
  const [phase, setPhase] = useState<Phase>({ state: "editing" });
  const alive = useRef(true);
  const sendRef = useRef<(requestId: string, text: string, attempt: number) => void>(() => undefined);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const fetchMe = useCallback(() => {
    if (!token) {
      setLoad({ state: "signin" });
      return;
    }
    setLoad({ state: "loading" });
    call<Me>("GET", "/me", { token })
      .then((me) => {
        if (!alive.current) return;
        const assignment = me.assignments.find((a) => a.id === id);
        setLoad(assignment ? { state: "ready", assignment } : { state: "missing" });
      })
      .catch((error: unknown) => {
        if (!alive.current) return;
        setLoad(error instanceof ApiFailure && error.code === "sign_in" ? { state: "signin" } : { state: "error" });
      });
  }, [id, token]);

  useEffect(() => { fetchMe(); }, [fetchMe]);

  const send = useCallback((requestId: string, text: string, attempt: number) => {
    if (!token || load.state !== "ready") return;
    const assignmentId = load.assignment.id;
    call<Submitted>("POST", `/assignments/${assignmentId}/rounds`, { token, body: { requestId, code: text } })
      .then((reply) => {
        if (!alive.current) return;
        setPhase(reply.kind === "round" ? { state: "round", round: reply.round } : { state: "none", message: reply.message });
      }, (error: unknown) => {
        if (!alive.current) return;
        if (error instanceof ApiFailure && error.status === null) {
          setPhase({ state: "sending", lost: true });
          window.setTimeout(() => sendRef.current(requestId, text, attempt + 1), retryIn(attempt));
          return;
        }
        const message = error instanceof ApiFailure
          ? (error.code === "code_unusable" ? CODE_UNUSABLE : error.message)
          : UNKNOWN;
        setPhase({ state: "refused", message });
      });
  }, [token, load]);
  sendRef.current = send;

  function handIn() {
    const requestId = crypto.randomUUID();
    setPhase({ state: "sending", lost: false });
    send(requestId, code, 0);
  }

  if (load.state === "loading") return <main className="defend"><p role="status">Loading your assignment...</p></main>;
  if (load.state === "signin") {
    return (
      <main className="defend">
        <div className="compile" role="alert">
          <p>Join the class again to continue.</p>
          <p><a href="#/join">Join a class</a></p>
        </div>
      </main>
    );
  }
  if (load.state === "error") {
    return (
      <main className="defend round">
        <h1>This assignment could not load.</h1>
        <p>Check your connection, then try again.</p>
        <div className="buttons"><button onClick={fetchMe}>Try again</button></div>
      </main>
    );
  }
  if (load.state === "missing") {
    return (
      <main className="defend round">
        <h1>This assignment is not in your class.</h1>
        <p><a href="#/class">Back to your class</a></p>
      </main>
    );
  }

  const { assignment: a } = load;
  if (a.closed) {
    return (
      <main className="defend round">
        <h1>This assignment has closed.</h1>
        <p>Ask your instructor if you still need to hand in.</p>
      </main>
    );
  }

  if (phase.state === "round") return <RoundPage token={token ?? ""} initial={phase.round} />;
  if (phase.state === "none") {
    return (
      <main className="defend round">
        <h1>Code handed in.</h1>
        <p>{phase.message}</p>
      </main>
    );
  }

  const sending = phase.state === "sending";
  const lines = code === "" ? 0 : code.split("\n").length;
  return (
    <main className="defend round">
      <h1>{a.title}</h1>
      <p className="lede">{a.instructions}</p>
      <div className="work"><Editor file="code.ts" value={code} readOnly={sending} onChange={setCode} /></div>
      <div className="actions">
        <button className="primary" disabled={sending || code.trim() === ""} onClick={handIn}>Hand in code</button>
        <span className="size">{lines} lines</span>
      </div>
      {code.trim() === "" && <p className="fine">Write or paste your function first.</p>}
      {sending && !phase.lost && <p role="status">Running your code...</p>}
      {sending && phase.lost && <div className="compile" role="alert">Your connection dropped. Trying again...</div>}
      {phase.state === "refused" && <div className="compile" role="alert">{phase.message}</div>}
    </main>
  );
}
