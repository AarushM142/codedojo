import { lazy, StrictMode, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/spline-sans";
import "@fontsource-variable/spline-sans-mono";
import "./styles.css";
import { byId } from "./challenges";
import { Home } from "./ui/Home";
import { Practise } from "./ui/Practise";
import { Fix } from "./ui/Fix";
import { Defend } from "./ui/Defend";
import { Instructor } from "./ui/Instructor";
import { Any } from "./ui/Any";
import { Recover } from "./ui/Recover";
import { StorageNotice } from "./ui/StorageNotice";
import { openElsewhere, useStore } from "./store";
import { ready as libraryReady } from "./library/ready";
import { currentAccount, onAccountChange, type Account } from "./account";

/** The knot, the mark of Code Dojo. Its colours are the brand's ink and accent. */
function Knot() {
  return (
    <svg className="logo" viewBox="0 22 120 98" aria-hidden="true">
      <path d="M0 30H40V60H0ZM80 30H120V60H80Z" fill="currentColor" />
      <path d="M41 67H58L36 118L8 104L35 65Z" fill="currentColor" />
      <path d="M62 67H79L85 65L112 104L84 118Z" fill="var(--accent)" />
      <rect x="42" y="24" width="36" height="42" rx="5" fill="var(--accent)" />
    </svg>
  );
}

// The class area and the library are loaded only when their routes open.
const ClassArea = lazy(() => import("./class"));
const Library = lazy(() => import("./library"));

/** While a prediction round is open in one tab, the code would give its answers away in another. */
function RoundOpen() {
  return (
    <main className="defend">
      <h1>A prediction round is open</h1>
      <p className="lede">Your code and the checks are hidden until it ends.</p>
      <p>Finish the round in your other tab, or close that tab. If it was closed already, this page comes back within two minutes.</p>
    </main>
  );
}

/** Whether this browser holds a teacher session or a joined class. Read from storage only, and kept up to date. */
function useAccount(): Account {
  const [account, setAccount] = useState(currentAccount);
  useEffect(() => onAccountChange(() => setAccount(currentAccount())), []);
  return account;
}

/** The menu's Log out. The session code loads here, only when someone presses it. */
async function logOut() {
  const { logOutHere } = await import("./class/session");
  await logOutHere();
}

function App() {
  const [hash, setHash] = useState(location.hash);
  const account = useAccount();
  useEffect(() => {
    const f = () => { setHash(location.hash); scrollTo(0, 0); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  const state = useStore();
  const [, tick] = useState(0);
  const hidden = openElsewhere(state);
  useEffect(() => {
    if (!hidden) return;
    const timer = setTimeout(() => tick((n) => n + 1), state.open!.until - Date.now() + 50);
    return () => clearTimeout(timer);
  }, [state.open]);
  // `#/library/<id>?topic=loops` : the query is what follows the first `?`, and the path is split at `/`.
  const [path, search = ""] = hash.split("?");
  const segments = path.split("/").slice(1);
  const [page, id] = segments;
  const challenge = id ? byId(id) : undefined;
  return (
    <>
      <header className="top">
        <a href="#/" className="brand" aria-label="Code Dojo home"><Knot />Code Dojo</a>
        <nav aria-label="Main">
          <a href="#/practise" aria-current={["practise", "any", "fix", "defend"].includes(page) ? "page" : undefined}>Practise</a>
          <a href="#/teach" aria-current={["teach", "instructor"].includes(page) ? "page" : undefined}>Teach a class</a>
          <a className="join" href="#/join" aria-current={["join", "class"].includes(page) ? "page" : undefined}>Join a class</a>
          {libraryReady && <a href="#/library" aria-current={page === "library" ? "page" : undefined}>Library</a>}
          {account.teacher || account.student
            ? <a href="#/settings" aria-current={page === "settings" ? "page" : undefined}>Settings</a>
            : <a href="#/teach">Log in</a>}
          {account.teacher && <button type="button" onClick={logOut}>Log out</button>}
        </nav>
      </header>
      <StorageNotice />
      <Suspense fallback={<main className="defend"><p role="status">Loading...</p></main>}>
        {hidden && ["fix", "defend", "any"].includes(page) ? <RoundOpen />
          : page === "any" ? <Any key={id ?? ""} link={id} />
          : page === "fix" && challenge ? <Fix key={id} challenge={challenge} />
          : page === "defend" && challenge ? <Defend key={id} challenge={challenge} />
          : page === "instructor" ? <Instructor />
          : page === "practise" ? <Practise />
          : page === "library" ? <Library path={segments.slice(1)} query={new URLSearchParams(search)} />
          : ["teach", "join", "class", "settings"].includes(page) ? <ClassArea segments={segments} />
          : <Home />}
      </Suspense>
    </>
  );
}

// The editor measures its lines once, so the code font has to be there first. Never wait longer than a second.
const font = document.fonts?.load('14px "Spline Sans Mono"') ?? Promise.resolve();
Promise.race([font, new Promise((r) => setTimeout(r, 1000))]).catch(() => {}).then(() => {
  createRoot(document.getElementById("root")!).render(<StrictMode><Recover><App /></Recover></StrictMode>);
  // Once the first page is up, the library loads in the background, if it is ready.
  if (libraryReady) void import("./library");
});
