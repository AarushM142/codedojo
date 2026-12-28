import { useEffect, useRef, useState } from "react";
import type { PageProps } from "../index";
import { accessToken, signInWithGoogle, signOut, supabase } from "../session";
import Classes from "./Classes";
import "./teach.css";

const FAILED = "Google sign-in did not finish. Try again.";
const COULD_NOT_OPEN = "Could not open Google. Check your connection and try again.";

interface Notice { tone: "alert" | "status"; text: string }

/** `#/teach`: signed out, the Google button. Signed in, the instructor's classes. */
export default function SignIn(_props: PageProps) {
  const [phase, setPhase] = useState<"checking" | "out" | "in">("checking");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    // Read the return from Google before the client takes its code out of the address.
    const returning = /[?&](code|error)=/.test(location.search + location.hash);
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
        if (live) { setPhase("out"); setNotice({ tone: "alert", text: COULD_NOT_OPEN }); }
      } finally {
        if (returning) history.replaceState(null, "", `${location.pathname}#/teach`);
      }
    })();
    return () => { live = false; };
  }, []);

  // An error takes keyboard focus, so it is heard at once.
  useEffect(() => {
    if (notice?.tone === "alert") alertRef.current?.focus();
  }, [notice]);

  async function leave() {
    setLeaving(true);
    try {
      await signOut();
      setPhase("out");
      setNotice({ tone: "status", text: "You are signed out." });
    } catch {
      setNotice({ tone: "alert", text: "Could not sign out. Try again." });
    } finally {
      setLeaving(false);
    }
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
    <>
      <div className="teach-account">
        <button type="button" className="quiet" disabled={leaving} onClick={leave}>Sign out</button>
        {notice?.tone === "alert" && <p className="compile" role="alert" tabIndex={-1} ref={alertRef}>{notice.text}</p>}
      </div>
      <Classes />
    </>
  );
  return (
    <main className="defend teach-sign-in">
      <h1>Sign in to Code Dojo</h1>
      <p className="lede">Use your Google account. There is no password to remember.</p>
      <button type="button" className="primary" disabled={busy} onClick={signIn}>Sign in with Google</button>
      <p className="fine"><a href="#/instructor">Just looking? See a sample class</a></p>
      {notice && (notice.tone === "alert"
        ? <p className="compile" role="alert" tabIndex={-1} ref={alertRef}>{notice.text}</p>
        : <p role="status">{notice.text}</p>)}
    </main>
  );
}
