import { useCallback, useEffect, useState } from "react";
import { call, ApiFailure } from "../client";
import type { Me, StudentAssignment } from "../api";
import { currentClass, type SavedClass } from "./student";
import "./join.css";

const LANGUAGE: Record<string, string> = { js: "JavaScript", python: "Python" };

type Load =
  | { state: "loading" }
  | { state: "ready"; me: Me }
  | { state: "signin" }
  | { state: "error" };

/** The open assignments for a student's token. Closed ones are listed, but cannot be opened. */
export function OpenAssignments({ saved }: { saved: SavedClass }) {
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const fetchMe = useCallback(() => {
    setLoad({ state: "loading" });
    call<Me>("GET", "/me", { token: saved.token })
      .then((me) => setLoad({ state: "ready", me }))
      .catch((error: unknown) => {
        setLoad(error instanceof ApiFailure && error.code === "sign_in" ? { state: "signin" } : { state: "error" });
      });
  }, [saved.token]);

  useEffect(() => { fetchMe(); }, [fetchMe]);

  if (load.state === "loading") return <p role="status">Loading your assignments...</p>;
  if (load.state === "signin") {
    return (
      <div className="compile" role="alert">
        <p>Join the class again to continue.</p>
        <p><a href={`#/join/${saved.code}`}>Join {saved.className}</a></p>
      </div>
    );
  }
  if (load.state === "error") {
    return (
      <div className="compile" role="alert">
        <p>Your assignments did not load. Check your connection.</p>
        <button type="button" onClick={fetchMe}>Try again</button>
      </div>
    );
  }
  const { me } = load;
  return (
    <>
      {me.class.archived && <p className="compile" role="alert">This class is archived. Ask your instructor.</p>}
      {me.assignments.length === 0
        ? <p>No assignments are open yet. Your instructor will tell you when to start.</p>
        : <ol className="tickets">{me.assignments.map((a) => <Ticket key={a.id} assignment={a} />)}</ol>}
    </>
  );
}

function Ticket({ assignment: a }: { assignment: StudentAssignment }) {
  const language = LANGUAGE[a.lang] ?? a.lang;
  if (a.closed) {
    return (
      <li>
        <div className="ticket" aria-disabled="true">
          <strong>{a.title}</strong>
          <small>{language}</small>
          <em>Closed</em>
          <small>This assignment has closed.</small>
        </div>
      </li>
    );
  }
  return (
    <li>
      <a className="ticket" href={`#/class/${a.id}`}>
        <strong>{a.title}</strong>
        <small>{language}</small>
        {a.closesAt && <small>Closes {new Date(a.closesAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</small>}
      </a>
    </li>
  );
}

/** The student's class, `#/class`: the class saved in this browser, and its open assignments. */
export default function ClassHome() {
  const saved = currentClass();
  if (!saved) {
    return (
      <main className="defend">
        <h1>No class yet</h1>
        <p>You have not joined a class on this browser. Ask your instructor for the class code.</p>
        <p><a href="#/join">Join a class</a></p>
      </main>
    );
  }
  return (
    <main className="defend">
      <h1>{saved.className}</h1>
      <p className="lede">You are signed in as {saved.name} on this browser.</p>
      <OpenAssignments saved={saved} />
      <p className="fine"><a href="#/settings">Leave this class on this browser</a></p>
    </main>
  );
}
