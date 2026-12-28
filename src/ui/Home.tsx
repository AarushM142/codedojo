import { challenges } from "../challenges";
import { useStore } from "../store";
import { Snippet, Stars } from "./bits";

export function Home() {
  const state = useStore();
  return (
    <main className="home">
      <section className="intro">
        <div>
          <h1>Your code is the examiner</h1>
          <p className="lede">
            Paste any function. We change one line, you predict what happens, and your own code marks the answer.
          </p>
          <p>Use any AI tool you like to write the code. The predictions are where you show that you understand it.</p>
          <div className="buttons">
            <a className="button primary" href="#/any">Defend any function</a>
            <a className="button" href="#/fix/saved">Start with a broken app</a>
            <a className="button" href="#/library">Practice library</a>
          </div>
        </div>
        <div className="patch hero-patch" aria-label="An example prediction question">
          <p className="q">One line of your search changes. Does it still find the last item?</p>
          <Snippet lines={[
            { type: "ctx", text: "let high = list.length - 1;" },
            { type: "del", text: "while (low <= high) {" },
            { type: "add", text: "while (low < high) {" },
            { type: "ctx", text: "  const mid = Math.floor((low + high) / 2);" },
          ]} />
          <p className="fine">An example of what you are asked. Yours will use the code you wrote.</p>
        </div>
      </section>

      <section aria-labelledby="bench">
        <h2 id="bench">Practice: repair a broken app, then defend the repair</h2>
        <ol className="tickets">
          {challenges.map((c) => {
            const s = state.sessions[c.id];
            return (
              <li key={c.id}>
                <a href={`#/fix/${c.id}`} className="ticket">
                  <span className="grade"><b>{c.difficulty}</b><small>out of 10</small></span>
                  <span className="body">
                    <strong>{c.title}</strong>
                    <q>{c.report}</q>
                  </span>
                  <span className="side">
                    <Stars n={s?.stars ?? 0} />
                    <small>{c.topic}</small>
                    <small>About {c.minutes} minutes</small>
                    <em>{!s ? "Start" : s.stars === 3 ? "Open again" : "Continue"}</em>
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="how" aria-labelledby="stars">
        <h2 id="stars">How the stars work</h2>
        <dl>
          <div><dt><Stars n={1} /></dt><dd>The reported problem is gone.</dd></div>
          <div><dt><Stars n={2} /></dt><dd>Every other check passes too.</dd></div>
          <div><dt><Stars n={3} /></dt><dd>You predicted your own code correctly, three out of three, against the clock.</dd></div>
        </dl>
      </section>
    </main>
  );
}
