import { useEffect, useState } from "react";
import { ApiFailure } from "../client";
import type { Board as BoardData, StudentWork } from "../api";
import { teacherCall } from "../session";
import { Viva } from "../../ui/Viva";
import type { Sheet } from "../../ui/contract";
import { sheetOf } from "./export";
import type { PageProps } from "../index";

/** Students whose record is read at once. The rest wait, so a class of 200 does not send 200 calls together. */
const AT_ONCE = 5;

/** `#/teach/assignment/:id/sheets`: one printed viva sheet for each student, from the board. */
export default function Sheets({ segments }: PageProps) {
  const assignmentId = segments[2] ?? "";
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setSheets(null);
    setFailure(null);
    (async () => {
      const board = await teacherCall<BoardData>("GET", `/assignments/${assignmentId}/board`);
      // Only students with a finished round need their record; the others get a sheet from the board alone.
      const withWork = board.rows.filter((row) => row.first !== null);
      const works = new Map<string, StudentWork>();
      for (let i = 0; i < withWork.length; i += AT_ONCE) {
        const batch = withWork.slice(i, i + AT_ONCE);
        const found = await Promise.all(batch.map((row) => teacherCall<StudentWork>("GET", `/assignments/${assignmentId}/students/${row.studentId}`)));
        found.forEach((work) => works.set(work.student.id, work));
      }
      if (current) setSheets(board.rows.map((row) => sheetOf(row, works.get(row.studentId) ?? null)));
    })().catch((error: unknown) => {
      if (current) setFailure(error instanceof ApiFailure ? error : new ApiFailure(500, "server", "Something went wrong. Try again."));
    });
    return () => { current = false; };
  }, [assignmentId, attempt]);

  if (failure?.status === 404) {
    return (
      <main className="instructor board">
        <h1>Assignment not found.</h1>
        <p><a href="#/teach">Back to your classes</a></p>
      </main>
    );
  }

  if (failure) {
    return (
      <main className="instructor board">
        <div className="compile" role="alert">
          <p>The sheets did not load. Try again.</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </div>
        <p><a href={`#/teach/assignment/${assignmentId}`}>Back to the board</a></p>
      </main>
    );
  }

  if (!sheets) return <main className="instructor board"><p role="status">Loading the sheets...</p></main>;
  if (sheets.length === 0) {
    return (
      <main className="instructor board">
        <h1>No sheets yet</h1>
        <p>No students have joined this class yet.</p>
        <p><a href={`#/teach/assignment/${assignmentId}`}>Back to the board</a></p>
      </main>
    );
  }

  return <Viva sheets={sheets} back={() => { location.hash = `#/teach/assignment/${assignmentId}`; }} />;
}
