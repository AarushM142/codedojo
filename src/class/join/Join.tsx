import { useEffect, useRef, useState, type FormEvent } from "react";
import { call, ApiFailure } from "../client";
import type { Joined, Me } from "../api";
import type { PageProps } from "../index";
import { OpenAssignments } from "./ClassHome";
import { browserId, forget, savedClasses, savedFor, saveJoin, type SavedClass } from "./student";
import "./join.css";

// The join may have been saved before the reply was lost. A retry then finds the name taken, so the message says what to do.
const NETWORK_MESSAGE = "We could not reach the server. Press Join class again. If it then says your name is taken, ask your instructor for a return code.";
const NAME_MESSAGE = "Type your name, then press Join class.";
const RETURN_MESSAGE = "Type the return code your instructor gave you.";

/** Tries the code with each saved class's token and no name. 201 is that class. 400 means the token is for another class, so the next is tried. Any other error stops. */
async function joinWithSavedToken(wanted: string): Promise<Joined | null> {
  for (const entry of savedClasses()) {
    try {
      return await call<Joined>("POST", "/join", { token: entry.token, body: { browser: browserId(), joinCode: wanted } });
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 400) continue;
      throw error;
    }
  }
  return null;
}

interface Notice { tone: "alert" | "status"; text: string }

/** The join page, `#/join` and `#/join/:code`. A student who joined before on this browser continues as the same student. */
export default function Join({ segments }: PageProps) {
  const [code, setCode] = useState(() => (segments[1] ?? "").toUpperCase().slice(0, 6));
  const [name, setName] = useState("");
  const [returnMode, setReturnMode] = useState(false);
  const [returnCode, setReturnCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [joined, setJoined] = useState<SavedClass | null>(null);
  const [warn, setWarn] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);

  // An error takes focus, so a keyboard or screen reader user hears it at once.
  useEffect(() => {
    if (notice?.tone === "alert") alertRef.current?.focus();
  }, [notice]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const wanted = code.trim().toUpperCase();
    // A return code names the student, so a saved sign-in is not used in that mode.
    const before = returnMode ? undefined : savedFor(wanted);
    if (returnMode && returnCode.trim() === "") return setNotice({ tone: "alert", text: RETURN_MESSAGE });

    setBusy(true);
    setNotice({ tone: "status", text: "Joining..." });
    try {
      if (before) {
        // Coming back on this browser: the saved token continues as the same student.
        const me = await call<Me>("GET", "/me", { token: before.token });
        setJoined(before);
        setNotice({ tone: "status", text: `You have joined ${me.class.name}. You stay signed in as ${before.name} on this browser.` });
        return;
      }
      // A saved class is tried first, so a student whose code was replaced keeps their student without a name.
      const viaSaved = returnMode ? null : await joinWithSavedToken(wanted);
      const reply = returnMode
        ? await call<Joined>("POST", "/join", { body: { browser: browserId(), returnCode: returnCode.trim() } })
        : viaSaved ?? (name.trim() === "" ? null : await call<Joined>("POST", "/join", { body: { browser: browserId(), joinCode: wanted, name: name.trim() } }));
      if (!reply) {
        setNotice({ tone: "alert", text: NAME_MESSAGE });
        return;
      }
      const entry: SavedClass = {
        classId: reply.class.id,
        className: reply.class.name,
        studentId: reply.student.id,
        name: reply.student.name,
        code: wanted,
        token: reply.token,
      };
      setWarn(!saveJoin(entry));
      setJoined(entry);
      setNotice({ tone: "status", text: `You have joined ${entry.className}. You stay signed in as ${entry.name} on this browser.` });
    } catch (error) {
      if (error instanceof ApiFailure && error.status === null) {
        setNotice({ tone: "alert", text: NETWORK_MESSAGE });
      } else if (before && error instanceof ApiFailure && error.code === "sign_in") {
        forget(before.classId);
        setNotice({ tone: "alert", text: "Your saved sign-in for this class no longer works. Type your name to join again." });
      } else {
        setNotice({ tone: "alert", text: error instanceof ApiFailure ? error.message : "Something went wrong. Try again." });
      }
    } finally {
      setBusy(false);
    }
  }

  if (joined) {
    return (
      <main className="defend">
        <section className="patch">
          <h1>Join your class</h1>
        </section>
        <p role="status">{notice?.text}</p>
        {warn && <p className="compile" role="alert">This browser will not keep your sign-in. Keep this page open, or ask for a return code next time.</p>}
        <h2>Your assignments</h2>
        <OpenAssignments saved={joined} />
      </main>
    );
  }

  return (
    <main className="defend">
      <section className="patch">
        <h1>Join your class</h1>
        <p className="lede">Type the code your instructor gave you, then your name.</p>
      </section>
      <form className="join-form" onSubmit={submit} noValidate>
        <div className="fine storage">
          <p>Code Dojo keeps these on its server:</p>
          <ul>
            <li>your name, the class you joined, and when you joined</li>
            <li>the code you submit for each round</li>
            <li>each question with its correct answer, what you answered, the result and the times</li>
            <li>a scrambled copy of the token that keeps you signed in</li>
            <li>a scrambled copy of any return code, with when it expires and whether it was used</li>
            <li>while a wrong class code is counted: your browser id and your network address, for 10 minutes, then deleted</li>
            <li>your teacher's email is held by the sign-in service, not by Code Dojo</li>
          </ul>
          <p>This browser keeps: your sign-in token, your student id, your name, the class you joined (its name and id), the class code you joined with, and a random browser id.</p>
          <p>No email or password is asked.</p>
        </div>
        {returnMode ? (
          <label>
            Return code
            <input
              className="join-code"
              value={returnCode}
              maxLength={100}
              autoComplete="off"
              onChange={(e) => setReturnCode(e.target.value.toUpperCase())}
              disabled={busy}
            />
          </label>
        ) : (
          <>
            <label>
              Class code
              <input
                className="join-code"
                value={code}
                maxLength={6}
                autoComplete="off"
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                disabled={busy}
              />
            </label>
            <label>
              Your name
              <input value={name} maxLength={60} autoComplete="off" onChange={(e) => setName(e.target.value)} disabled={busy} />
            </label>
          </>
        )}
        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Joining..." : returnMode ? "Continue" : "Join class"}
          </button>
          <button type="button" className="quiet" onClick={() => setReturnMode((on) => !on)} disabled={busy}>
            {returnMode ? "I have a name, not a return code" : "I have a return code"}
          </button>
        </div>
      </form>
      {notice && (
        notice.tone === "alert"
          ? <div className="compile" role="alert" tabIndex={-1} ref={alertRef}>{notice.text}</div>
          : <p role="status">{notice.text}</p>
      )}
    </main>
  );
}
