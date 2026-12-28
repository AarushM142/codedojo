import { useState } from "react";
import { Tiles } from "./Tiles";
import { Stars } from "./bits";

// The example question runs the changed search in the page, so its answer is real.
const example = [1, 3, 5, 7];
function findsLast(strict: boolean) {
  let low = 0;
  let high = example.length - 1;
  const target = example[high];
  while (strict ? low < high : low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (example[mid] === target) return true;
    if (example[mid] < target) low = mid + 1;
    else high = mid - 1;
  }
  return false;
}
const answer = findsLast(true) ? "Yes" : "No";

export function Home() {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <main className="home">
      <section className="intro" aria-labelledby="hero-title">
        <h1 id="hero-title">Your code is the examiner</h1>
        <p className="lede">Paste any function. We change one line, you predict what happens, and your own code marks the answer.</p>
        <p>Use any AI tool you like to write the code. The predictions are where you show that you understand it.</p>
        <div className="go">
          <a className="pill" href="#/any">Defend any function</a>
          <a className="more" href="#/practise">Practise with a broken app</a>
        </div>
      </section>

      <section className="quiz" aria-labelledby="quiz-title">
        <div className="stage">
          <pre className="code" aria-label="A binary search, with one line changed">
            <span className="line">{"while (low <"}<span className="gone" aria-hidden="true">=</span>{" high) {"}</span>
            <span className="line">{"  const mid = Math.floor((low + high) / 2);"}</span>
          </pre>
        </div>
        <h2 id="quiz-title">One line of your search changes. Does it still find the last item?</h2>
        <div className="answers" role="group" aria-label="Your answer">
          {["Yes", "No"].map((a) => (
            <button key={a} type="button" aria-pressed={picked === a} onClick={() => setPicked(a)}>{a}</button>
          ))}
        </div>
        <p className="said" aria-live="polite">
          {picked === null ? "" : picked === answer
            ? <><b>Right.</b> With {"<"} the loop stops before it checks the last item.</>
            : <><b>Not quite.</b> Run it in your head: the loop stops before it checks the last item.</>}
        </p>
        <p className="note">Use any AI tool you like to write the code. The predictions are where you show that you understand it.</p>
      </section>

      <section className="practice" aria-labelledby="practice-title">
        <h2 id="practice-title">Practice: repair a broken app, then defend the repair</h2>
        <Tiles />
      </section>

      <section className="stars-how" aria-labelledby="stars">
        <h2 id="stars">How the stars work</h2>
        <ol>
          <li><Stars n={1} /><p>The reported problem is gone.</p></li>
          <li><Stars n={2} /><p>Every other check passes too.</p></li>
          <li><Stars n={3} /><p>You predicted your own code correctly, three out of three, against the clock.</p></li>
        </ol>
      </section>

      <section className="class" aria-labelledby="class-title">
        <div className="box">
          <h2 id="class-title">Working with a class?</h2>
          <div className="go">
            <a className="pill" href="#/join">Join a class</a>
            <a className="pill" href="#/teach">Teach a class</a>
          </div>
        </div>
      </section>
    </main>
  );
}
