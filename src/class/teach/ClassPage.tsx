import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiFailure } from "../client";
import type { AssignmentInfo, ClassDetail, ReturnCode } from "../api";
import type { PageProps } from "../index";
import { teacherCall } from "../session";
import "./teach.css";

const LOAD_FAILED = "This class did not load. Try again.";
const COPIED = "Link copied. Students can open it and type their name.";

interface Notice { tone: "alert" | "status"; text: string }
type Panel = "rename" | "archive" | "delete" | "code" | null;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const dateOf = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "No closing time");

/** `#/teach/class/:id`: one class, its join code, students and assignments. */
export default function ClassPage({ segments }: PageProps) {
  const id = segments[2] ?? "";
  const [detail, setDetail] = useState<ClassDetail | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "signin" | "failed">("loading");
  const [panel, setPanel] = useState<Panel>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [codes, setCodes] = useState<Record<string, ReturnCode>>({});
  const alertRef = useRef<HTMLParagraphElement>(null);

  async function load() {
    setState("loading");
    try {
      const found = await teacherCall<ClassDetail>("GET", `/classes/${encodeURIComponent(id)}`);
      setDetail(found);
      setState("ready");
    } catch (error) {
      const code = error instanceof ApiFailure ? error.code : null;
      setState(code === "not_found" ? "missing" : code === "sign_in" ? "signin" : "failed");
    }
  }

  useEffect(() => { void load(); }, [id]);
  useEffect(() => {
    if (notice?.tone === "alert") alertRef.current?.focus();
  }, [notice]);

  /** Runs one change. A failure shows the API's own plain message. */
  async function change(work: () => Promise<void>, done: string) {
    setBusy(true);
    setNotice(null);
    try {
      await work();
      setPanel(null);
      setNotice({ tone: "status", text: done });
      await load();
    } catch (error) {
      setNotice({ tone: "alert", text: error instanceof ApiFailure ? error.message : LOAD_FAILED });
    } finally {
      setBusy(false);
    }
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") return setNotice({ tone: "alert", text: "Type a class name first." });
    void change(() => teacherCall("PATCH", `/classes/${encodeURIComponent(id)}`, { name: trimmed }).then(() => undefined), "Class renamed.");
  }

  if (state === "loading") return <main className="instructor"><p role="status">Loading the class...</p></main>;
  if (state === "missing") return <main className="instructor"><h1>Class not found.</h1><p>It may belong to another account or may have been deleted.</p></main>;
  if (state === "signin") return <main className="instructor"><h1>Sign in to Code Dojo to open this class</h1><p><a href="#/teach">Go to sign in</a></p></main>;
  if (state === "failed" || !detail) {
    return (
      <main className="instructor">
        <div className="compile" role="alert" tabIndex={-1}><p>{LOAD_FAILED}</p><button type="button" onClick={load}>Try again</button></div>
      </main>
    );
  }

  const link = `${location.origin}/#/join/${detail.joinCode}`;
  const { counts } = detail;
  return (
    <main className="instructor teach">
      <h1>{detail.name}{detail.archived && <span className="tag">Archived</span>}</h1>
      <div className="toolbar">
        <div className="buttons">
          <button type="button" onClick={() => { setName(detail.name); setPanel(panel === "rename" ? null : "rename"); }}>Rename</button>
          <button type="button" onClick={() => void change(() => teacherCall("PATCH", `/classes/${encodeURIComponent(id)}`, { archived: !detail.archived }).then(() => undefined), detail.archived ? "Class restored." : "Class archived. Students cannot join it.")} disabled={busy}>
            {detail.archived ? "Restore" : "Archive"}
          </button>
          <button type="button" onClick={() => setPanel(panel === "delete" ? null : "delete")}>Delete class</button>
        </div>
      </div>
      {notice && (notice.tone === "alert"
        ? <p className="compile" role="alert" tabIndex={-1} ref={alertRef}>{notice.text}</p>
        : <p role="status">{notice.text}</p>)}
      {panel === "rename" && (
        <form className="teach-form" onSubmit={rename} noValidate>
          <label htmlFor="rename-class">Class name</label>
          <input id="rename-class" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="primary" disabled={busy}>Save name</button>
        </form>
      )}
      {panel === "delete" && (
        <div className="compile">
          <p>{`Delete ${detail.name}? This removes ${plural(counts.assignments, "assignment")}, ${plural(counts.students, "student")}, ${plural(counts.rounds, "round")}, their code and their answers. This cannot be undone.`}</p>
          <div className="buttons">
            <button type="button" className="primary" disabled={busy} onClick={() => void change(async () => {
              await teacherCall("DELETE", `/classes/${encodeURIComponent(id)}`);
              location.hash = "#/teach";
            }, "Class deleted.")}>Delete class</button>
            <button type="button" onClick={() => setPanel(null)}>Keep class</button>
          </div>
        </div>
      )}
      <section aria-labelledby="join-heading">
        <h2 id="join-heading">Join code</h2>
        <p className="join-code"><code>{detail.joinCode}</code></p>
        <div className="buttons">
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(link); setNotice({ tone: "status", text: COPIED }); }}>Copy link</button>
          <button type="button" onClick={() => setPanel(panel === "code" ? null : "code")}>Replace code</button>
        </div>
        {panel === "code" && (
          <div className="compile">
            <p>The old code stops working at once. Students who have not joined yet need the new code.</p>
            <div className="buttons">
              <button type="button" className="primary" disabled={busy} onClick={() => void change(() => teacherCall("PATCH", `/classes/${encodeURIComponent(id)}`, { newJoinCode: true }).then(() => undefined), "Join code replaced. The old code no longer works.")}>Replace code</button>
              <button type="button" onClick={() => setPanel(null)}>Keep the code</button>
            </div>
          </div>
        )}
      </section>
      <section aria-labelledby="students-heading">
        <h2 id="students-heading">Students</h2>
        {detail.students.length === 0
          ? <p>No students yet. Share the join code. Names appear here when students join.</p>
          : (
            <div className="scroll">
              <table>
                <thead><tr><th scope="col">Student</th><th scope="col">Joined</th><th scope="col">Return code</th></tr></thead>
                <tbody>
                  {detail.students.map((s) => (
                    <tr key={s.id}>
                      <td data-label="Student">{s.name}</td>
                      <td data-label="Joined">{dateOf(s.joinedAt)}</td>
                      <td data-label="Return code">
                        {codes[s.id]
                          ? <><code>{codes[s.id].code}</code><small>Valid for 10 minutes. It works once, on any device.</small></>
                          : <button type="button" onClick={() => void makeCode(s.id)}>Make return code</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </section>
      <section aria-labelledby="assignments-heading">
        <h2 id="assignments-heading">Assignments</h2>
        {detail.assignments.length === 0
          ? <><p>No assignments yet.</p><button type="button" className="primary" onClick={() => { location.hash = `#/teach/class/${id}/new`; }}>New assignment</button></>
          : (
            <>
              <div className="toolbar"><button type="button" className="primary" onClick={() => { location.hash = `#/teach/class/${id}/new`; }}>New assignment</button></div>
              <div className="scroll">
                <table>
                  <thead><tr><th scope="col">Title</th><th scope="col">Language</th><th scope="col">Closes</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
                  <tbody>
                    {detail.assignments.map((a) => <AssignmentRow key={a.id} a={a} />)}
                  </tbody>
                </table>
              </div>
            </>
          )}
      </section>
    </main>
  );

  async function makeCode(studentId: string) {
    setNotice(null);
    try {
      const made = await teacherCall<ReturnCode>("POST", `/students/${encodeURIComponent(studentId)}/return-code`);
      setCodes({ ...codes, [studentId]: made });
    } catch (error) {
      setNotice({ tone: "alert", text: error instanceof ApiFailure ? error.message : LOAD_FAILED });
    }
  }
}

/** One assignment row. The edit page finds the assignment again by itself, so the link needs nothing else. */
function AssignmentRow({ a }: { a: AssignmentInfo }) {
  return (
    <tr>
      <td data-label="Title">{a.title}{a.closed && <span className="tag">Closed</span>}</td>
      <td data-label="Language">{a.lang === "js" ? "JavaScript" : "Python"}</td>
      <td data-label="Closes">{dateOf(a.closesAt)}</td>
      <td><a className="button" href={`#/teach/assignment/${a.id}`} aria-label={`See results for ${a.title}`}>See results</a> <a className="button" href={`#/teach/assignment/${a.id}/edit`}>Edit</a></td>
    </tr>
  );
}
