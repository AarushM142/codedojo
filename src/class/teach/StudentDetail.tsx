import { useEffect, useState } from "react";
import { ApiFailure } from "../client";
import type { StudentWork } from "../api";
import { teacherCall } from "../session";

const fetchWork = (assignmentId: string, studentId: string) => teacherCall<StudentWork>("GET", `/assignments/${assignmentId}/students/${studentId}`);

const statusWords: Record<StudentWork["rounds"][number]["status"], string> = {
  open: "Open now",
  finished: "Finished",
  left: "Left early",
  too_simple: "Too short to ask about",
  used_up: "No new questions left",
};

/** One student's code and answers, opened from the board. `load` is the API call; a test can pass its own. */
export default function StudentDetail({ segments, load = fetchWork }: { segments: string[]; load?: (assignmentId: string, studentId: string) => Promise<StudentWork> }) {
  const assignmentId = segments[2] ?? "";
  const studentId = segments[4] ?? "";
  const [work, setWork] = useState<StudentWork | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setWork(null);
    setFailure(null);
    load(assignmentId, studentId).then(
      (next) => { if (current) setWork(next); },
      (error: unknown) => { if (current) setFailure(error instanceof ApiFailure ? error : new ApiFailure(500, "server", "Something went wrong. Try again.")); },
    );
    return () => { current = false; };
  }, [assignmentId, studentId, load, attempt]);

  if (failure?.status === 404) {
    return (
      <main className="instructor board">
        <h1>Student not found.</h1>
        <p><a href={`#/teach/assignment/${assignmentId}`}>Back to the board</a></p>
      </main>
    );
  }

  if (failure) {
    return (
      <main className="instructor board">
        <div className="compile" role="alert">
          <p>This record did not load. Try again.</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
        <p><a href={`#/teach/assignment/${assignmentId}`}>Back to the board</a></p>
      </main>
    );
  }

  if (!work) {
    return <main className="instructor board"><p role="status">Loading the student's work...</p></main>;
  }

  return (
    <main className="instructor board">
      <p><a href={`#/teach/assignment/${assignmentId}`}>Back to the board</a></p>
      <h1>{work.student.name}</h1>
      <p className="lede">{work.row.label}. {work.row.action}.</p>
      <p className="fine">This shows what the defence did and did not show. It does not prove that a student cheated.</p>
      {work.rounds.length === 0 ? <p>No rounds yet.</p> : null}
      {work.rounds.map((round) => (
        <section key={round.n}>
          <h2>Round {round.n}</h2>
          <p>{statusWords[round.status]}.{round.size > 0 ? ` ${round.size === 2 ? "Short round: " : ""}${round.right} of ${round.size} right.` : ""}</p>
          <pre className="code">{round.code}</pre>
          {round.answers.map((answer) => (
            <article key={answer.index}>
              <h3>Question {answer.index + 1}</h3>
              <p>{answer.question.prompt}</p>
              <p>They chose: {answer.chosen.join(", ") || "nothing"}</p>
              <p>Right answer: {answer.answer.join(", ")}</p>
              <p>{answer.right ? "Right." : "Wrong."}{answer.timedOut ? " Out of time." : ""}</p>
              {answer.evidence.length > 0 ? <ul>{answer.evidence.map((line) => <li key={line}>{line}</li>)}</ul> : null}
              {answer.why.length > 0 ? <ul>{answer.why.map((line) => <li key={line}>{line}</li>)}</ul> : null}
            </article>
          ))}
        </section>
      ))}
    </main>
  );
}
