import { useEffect, useRef, useState } from "react";
import type { PageProps } from "./index";
import { currentAccount, onAccountChange, type Notice } from "../account";
import { logOutHere, teacherEmail } from "./session";
import { forget, savedClasses, type SavedClass } from "./join/student";
import "./teach/teach.css";

/** `#/settings`: what this browser holds, and how to log out or leave a class. Nothing here is sent to the server. */
export default function Settings(_props: PageProps) {
  const [changed, setChanged] = useState(0);
  const [email, setEmail] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<SavedClass | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  // Where focus goes once the confirm panel closes: back to its button after Cancel.
  const focusLeave = useRef<string | null>(null);
  const account = currentAccount();
  const classes = savedClasses();

  useEffect(() => onAccountChange(() => setChanged((n) => n + 1)), []);

  // The focused button leaves the page with the confirm panel, so focus goes to a place that stays.
  useEffect(() => {
    if (leaving === null && focusLeave.current) {
      document.getElementById(focusLeave.current)?.focus();
      focusLeave.current = null;
    }
  }, [leaving]);
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  useEffect(() => {
    let live = true;
    if (account.teacher) {
      teacherEmail().then((found) => { if (live) setEmail(found); }, () => { if (live) setEmail(null); });
    }
    return () => { live = false; };
  }, [account.teacher, changed]);

  async function logOut() {
    setBusy(true);
    await logOutHere();
    setBusy(false);
  }

  // Deletes this browser's sign-in for one class. Nothing on the server changes, and the student's work stays there.
  function leave(saved: SavedClass) {
    forget(saved.classId);
    setLeaving(null);
    setNotice({ tone: "status", text: `Your sign-in for ${saved.className} is deleted from this browser. Nothing on the server changed.` });
  }

  const nobody = !account.teacher && classes.length === 0;

  return (
    <main className="defend settings-page">
      <h1>Settings</h1>
      {notice && <p role="status" tabIndex={-1} ref={noticeRef}>{notice.text}</p>}

      {account.teacher && (
        <section className="account-panel" aria-labelledby="settings-teacher">
          <h2 id="settings-teacher">Teacher</h2>
          {email ? <p>Signed in with Google as {email}.</p> : <p role="status">Checking your sign-in...</p>}
          <button type="button" disabled={busy} onClick={logOut}>Log out</button>
        </section>
      )}

      {classes.length > 0 && (
        <section className="account-panel" aria-labelledby="settings-student">
          <h2 id="settings-student">Student</h2>
          <ul className="plain">
            {classes.map((saved) => (
              <li key={saved.classId}>
                <p>You are signed in as <strong>{saved.name}</strong> in <strong>{saved.className}</strong> on this browser.</p>
                {leaving?.classId === saved.classId ? (
                  <div className="leave" role="group" aria-label={`Leave ${saved.className}`}>
                    <p>
                      Leave {saved.className} on this browser? Your sign-in for it is deleted from this browser only. Nothing on the server changes, and your work stays with your teacher.
                    </p>
                    <p>
                      To come back, you will need a return code from your teacher, because your name is already used in this class.
                      If a round is open, its clock keeps running while you are away.
                    </p>
                    <div className="actions-row">
                      <button type="button" className="primary" onClick={() => leave(saved)}>Yes, leave this class</button>
                      <button type="button" onClick={() => { focusLeave.current = `leave-${saved.classId}`; setLeaving(null); }}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" id={`leave-${saved.classId}`} onClick={() => setLeaving(saved)}>Leave this class on this browser</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {nobody && (
        <section className="account-panel" aria-labelledby="settings-none">
          <h2 id="settings-none">You are not signed in.</h2>
          <p><a href="#/teach">Log in</a> to teach a class, or <a href="#/join">join a class</a>.</p>
        </section>
      )}
    </main>
  );
}
