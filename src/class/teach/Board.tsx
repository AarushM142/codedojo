import { useCallback, useEffect, useRef, useState } from "react";
import { ApiFailure } from "../client";
import type { Board as BoardData, BoardRow, VerdictKey } from "../api";
import { teacherCall } from "../session";
import { boardCsv, downloadCsv, roundText } from "./export";
import "./board.css";

/** Asks again this often while the page is visible (AC-4.2). */
const EVERY_MS = 3000;
/** A request with no reply after this long counts as offline, and the next ask goes ahead. */
const LIMIT_MS = 5000;

/** The board as the signed-in instructor. Without a session the reply is `sign_in`. */
const fetchBoard = (assignmentId: string) => teacherCall<BoardData>("GET", `/assignments/${assignmentId}/board`);

/** Settles with the request, or as offline when it has not answered in time. A late answer is ignored. */
function withLimit<T>(request: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ApiFailure(null, null, "The server did not answer.")), ms);
    request.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error: unknown) => { clearTimeout(timer); reject(error); },
    );
  });
}

/** Colour of the verdict button. The classes are in styles.css. */
const colourOf = (verdict: VerdictKey) =>
  verdict === "failed" ? "bad" : verdict === "partly" ? "warn" : verdict === "defended" ? "good" : "wait";

/** Verdicts that need a conversation with the student. */
const needsTalk = (verdict: VerdictKey) => verdict === "failed" || verdict === "not_questionable" || verdict === "partly";

const detailText = (score: NonNullable<BoardRow["first"]>) =>
  `Round ${score.n}: ${score.right} of ${score.size} right${score.size === 2 ? " (short round)" : ""}.`;

/** A file name from the assignment title: letters and digits, joined by dashes. */
const slug = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "board";

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** What a refresh can change for one row. A row whose signature changed counts as a new result. */
const signature = (row: BoardRow) => JSON.stringify([row.verdict, row.first, row.latest, row.left, row.openNow, row.usedUp]);

/** The teacher's board for one assignment. `load` is the API call; a test can pass its own. */
export default function Board({ segments, load = fetchBoard }: { segments: string[]; load?: (assignmentId: string) => Promise<BoardData> }) {
  // A new assignment starts with a fresh page: the rows, the open rows and the offline state of the last one are not kept.
  return <BoardView key={segments[2] ?? ""} segments={segments} load={load} />;
}

function BoardView({ segments, load }: { segments: string[]; load: (assignmentId: string) => Promise<BoardData> }) {
  const assignmentId = segments[2] ?? "";
  const [data, setData] = useState<BoardData | null>(null);
  const [replyAt, setReplyAt] = useState<string | null>(null);
  const [failure, setFailure] = useState<ApiFailure | null>(null);
  const [news, setNews] = useState(0);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const busy = useRef(false);
  const seen = useRef<Map<string, string>>(new Map());

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const next = await withLimit(load(assignmentId), LIMIT_MS);
      const before = seen.current;
      const now = new Map(next.rows.map((row) => [row.studentId, signature(row)]));
      const changed = before.size === 0 ? 0 : next.rows.filter((row) => before.get(row.studentId) !== now.get(row.studentId)).length;
      seen.current = now;
      setNews(changed);
      setData(next);
      setReplyAt(new Date().toISOString());
      setFailure(null);
    } catch (error) {
      setFailure(error instanceof ApiFailure ? error : new ApiFailure(500, "server", "Something went wrong. Try again."));
    } finally {
      busy.current = false;
    }
  }, [assignmentId, load]);

  useEffect(() => {
    void refresh();
    const onVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = setInterval(onVisible, EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const toggle = (studentId: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(studentId)) next.delete(studentId);
    else next.add(studentId);
    return next;
  });

  if (failure?.status === 404 && data === null) {
    return (
      <main className="instructor board">
        <h1>Assignment not found.</h1>
        <p><a href="#/teach">Back to your classes</a></p>
      </main>
    );
  }

  const rows = data ? [...data.rows].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)) : [];
  const offline = failure !== null && failure.status === null;

  return (
    <main className="instructor board">
      <h1>{data ? data.assignment.title : "Board"}</h1>
      {data ? <p className="lede">Worst first. {rows.filter((row) => needsTalk(row.verdict)).length} of {rows.length} need a conversation.</p> : null}
      <p className="fine">This shows what the defence did and did not show. It does not prove that a student cheated.</p>

      {!data && !failure ? <p className="state" role="status">Loading the board...</p> : null}

      {failure ? (
        <div className="compile" role="alert">
          {offline
            ? <p>{data ? `Offline. Showing the board from ${clock(replyAt ?? "")}. Trying again.` : "Offline. The board did not load. Trying again."}</p>
            : <p>{data ? `The board did not load. Showing the board from ${clock(replyAt ?? "")}. Try again.` : "The board did not load. Try again."}</p>}
          {offline ? null : <button type="button" onClick={() => void refresh()}>Try again</button>}
        </div>
      ) : null}

      {data && rows.length === 0 ? <p className="state">No students have joined yet. Share the class code.</p> : null}

      {data && rows.length > 0 ? (
        <>
          <p className="fine">Updated {clock(replyAt ?? "")}. Refreshes every 3 seconds.</p>
          {news > 0 ? <p role="status">{news} new results.</p> : null}
          <p className="actions">
            <a href={`#/teach/assignment/${assignmentId}/sheets`}>Viva sheets</a>
            <button type="button" onClick={() => downloadCsv(`${slug(data.assignment.title)}.csv`, boardCsv(data))}>Download CSV</button>
          </p>
          <div className="scroll" role="region" aria-label="Students" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Verdict</th>
                  <th scope="col">Do next</th>
                  <th scope="col">First round</th>
                  <th scope="col">Latest round</th>
                  <th scope="col">Check</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <BoardRowPair key={row.studentId} row={row} assignmentId={assignmentId} isOpen={open.has(row.studentId)} onToggle={() => toggle(row.studentId)} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </main>
  );
}

function BoardRowPair({ row, assignmentId, isOpen, onToggle }: { row: BoardRow; assignmentId: string; isOpen: boolean; onToggle: () => void }) {
  const detailId = `detail-${row.studentId}`;
  return (
    <>
      <tr className="row">
        <th scope="row">{row.name}</th>
        <td data-label="Verdict">
          <button type="button" className={`verdict ${colourOf(row.verdict)}`} aria-expanded={isOpen} aria-controls={detailId} onClick={onToggle}>
            {row.label}
          </button>
        </td>
        <td data-label="Do next">
          {row.action}
          {row.usedUp ? <small>No new questions left</small> : null}
          {row.openNow ? <small>Round open now</small> : null}
        </td>
        <td data-label="First round">{roundText(row.first)}</td>
        <td data-label="Latest round">{roundText(row.latest)}</td>
        <td data-label="Check">
          <a href={`#/teach/assignment/${assignmentId}/student/${row.studentId}`} aria-label={`Open ${row.name}`}>Open</a>
        </td>
      </tr>
      {isOpen ? (
        <tr className="detail" id={detailId}>
          <td colSpan={6}>
            <p><strong>What was seen</strong></p>
            <p>First round. {row.first === null ? "No finished round yet." : detailText(row.first)}</p>
            <p>Latest round. {row.latest === null ? "No later round." : detailText(row.latest)}</p>
            {row.left > 0 ? <p>Rounds started and left early: {row.left}.</p> : null}
            {row.openNow ? <p>A round is open now.</p> : null}
            {row.usedUp ? <p>There are no new questions left about this code. The verdict stays.</p> : null}
          </td>
        </tr>
      ) : null}
    </>
  );
}
