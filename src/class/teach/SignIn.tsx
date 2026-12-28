import { useEffect, useRef, useState } from "react";
import type { PageProps } from "../index";
import { accessToken, logOutHere, signInWithGoogle, supabase } from "../session";
import { onAccountChange, takeNotice, type Notice } from "../../account";
import Classes from "./Classes";
import "./teach.css";

const FAILED = "Google sign-in did not finish. Try again.";
const COULD_NOT_OPEN = "Could not open Google. Check your connection and try again.";

/** `#/teach`: signed out, the Google button. Signed in, the instructor's classes. */
export default function SignIn(_props: PageProps) {
  const [phase, setPhase] = useState<"checking" | "out" | "in">("checking");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [changed, setChanged] = useState(0);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef(false);

  // A sign-in or sign-out anywhere (this tab, another tab, or a dead session found later) checks again.
  useEffect(() => onAccountChange(() => setChanged((n) => n + 1)), []);

  useEffect(() => {
    // Read the return from Google before the client takes its code out of the address.
    const returning = /[?&](code|error)=/.test(location.search + location.hash);
    // Taken first, before anything can fail, so a message left by Log out is never lost, even with no connection.
    const left = takeNotice();
    if (left) { focusNext.current = true; setNotice(left); }
    let live = true;
    (async () => {
      try {
        await supabase();
        const token = await accessToken();
        if (!live) return;
        if (token) return setPhase("in");
        setPhase("out");
        if (returning) setNotice({ tone: "alert", text: FAILED });
      } catch {
        if (live) {
          setPhase("out");
          setNotice((prev) => left ?? prev ?? { tone: "alert", text: COULD_NOT_OPEN });
        }
      } finally {
        if (returning) history.replaceState(null, "", `${location.pathname}#/teach`);
      }
    })();
    return () => { live = false; };
  }, [changed]);

  // An error takes keyboard focus, so it is heard at once. So does a message left by Log out, which the page was opened to show.
  // The message is drawn only once the page has checked the sign-in, so focus waits until it is on screen.
  useEffect(() => {
    if (notice && (notice.tone === "alert" || focusNext.current) && alertRef.current) {
      alertRef.current.focus();
      focusNext.current = false;
    }
  }, [notice, phase]);

  async function leave() {
    setLeaving(true);
    // The sign-in state changes, so this page checks again and shows the message the sign-out left.
    await logOutHere();
    setLeaving(false);
  }

  async function signIn() {
    setBusy(true);
    setNotice({ tone: "status", text: "Opening Google..." });
    try {
      await signInWithGoogle();
    } catch {
      setBusy(false);
      setNotice({ tone: "alert", text: COULD_NOT_OPEN });
    }
  }

  if (phase === "checking") return <main className="defend"><p role="status">Loading...</p></main>;
  if (phase === "in") return (
    <Classes
      account={<button type="button" className="quiet" disabled={leaving} onClick={leave}>Log out</button>}
      under={notice && (notice.tone === "alert"
        ? <p className="compile" role="alert" tabIndex={-1} ref={alertRef}>{notice.text}</p>
        : <p role="status" tabIndex={-1} ref={alertRef}>{notice.text}</p>)}
    />
  );
  return (
    <main className="defend teach-sign-in">
      <h1>Sign in to Code Dojo</h1>
      <p className="lede">Use your Google account. There is no password to remember.</p>
      <button type="button" className="primary" disabled={busy} onClick={signIn}>Sign in with Google</button>
      <p className="fine"><a href="#/instructor">Just looking? See a sample class</a></p>
      {notice && (notice.tone === "alert"
        ? <p className="compile" role="alert" tabIndex={-1} ref={alertRef}>{notice.text}</p>
        : <p role="status" tabIndex={-1} ref={alertRef}>{notice.text}</p>)}
    </main>
  );
}
