import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiFailure } from "../client";
import type { ClassInfo } from "../api";
import { teacherCall } from "../session";
import "./teach.css";

const LOAD_FAILED = "Your classes did not load. Check your connection.";
const NO_NAME = "Type a class name first.";

interface Notice { tone: "alert" | "status"; text: string }

/** `#/teach` when signed in: the instructor's classes, newest first. */
/** The teacher's classes. `account` (Sign out) sits at the end of the toolbar; `under` shows under it. */
export default function Classes({ account, under }: { account?: ReactNode; under?: ReactNode }) {
  const [classes, setClasses] = useState<ClassInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);

  async function load() {
    setFailed(false);
    setClasses(null);
    try {
      setClasses((await teacherCall<{ classes: ClassInfo[] }>("GET", "/classes")).classes);
    } catch {
      setFailed(true);
    }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (notice?.tone === "alert") alertRef.current?.focus();
  }, [notice]);

  async function create(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed === "") return setNotice({ tone: "alert", text: NO_NAME });
    setBusy(true);
    try {
      await teacherCall<ClassInfo>("POST", "/classes", { name: trimmed });
      setName("");
      setAdding(false);
      setNotice({ tone: "status", text: "Class created. Share its join code with your students." });
      await load();
    } catch (error) {
      setNotice({ tone: "alert", text: error instanceof ApiFailure ? error.message : LOAD_FAILED });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="instructor teach">
      <h1>Your classes</h1>
      <div className="toolbar">
        <button type="button" className="primary" onClick={() => setAdding(!adding)} aria-expanded={adding}>New class</button>
        {account}
      </div>
      {under}
      {adding && (
        <form className="teach-form" onSubmit={create} noValidate>
          <label htmlFor="class-name">Class name</label>
          <input id="class-name" name="class-name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="primary" disabled={busy}>Create class</button>
        </form>
      )}
      {notice && (notice.tone === "alert"
        ? <p className="compile" role="alert" tabIndex={-1} ref={alertRef}>{notice.text}</p>
        : <p role="status">{notice.text}</p>)}
      {failed && (
        <div className="compile" role="alert" tabIndex={-1}>
          <p>{LOAD_FAILED}</p>
          <button type="button" onClick={load}>Try again</button>
        </div>
      )}
      {!failed && classes === null && <p role="status">Loading your classes...</p>}
      {!failed && classes?.length === 0 && <p>You have no classes yet. Create one to get a join code for your students.</p>}
      {!failed && classes && classes.length > 0 && (
        <div className="scroll">
          <table>
            <thead><tr><th scope="col">Class</th><th scope="col">Students</th><th scope="col">Assignments</th><th scope="col">Join code</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {classes.map((c) => (
                <tr key={c.id}>
                  <td data-label="Class">{c.name}{c.archived && <span className="tag">Archived</span>}</td>
                  <td data-label="Students">{c.counts.students}</td>
                  <td data-label="Assignments">{c.counts.assignments}</td>
                  <td data-label="Join code"><code>{c.joinCode}</code></td>
                  <td><button type="button" onClick={() => { location.hash = `#/teach/class/${c.id}`; }}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
