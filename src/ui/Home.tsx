import { useState } from "react";
import { Tiles } from "./Tiles";
import { Stars } from "./bits";

// The example runs the changed search in the page, so its answer and its trace are real.
const example = [3, 8, 12, 19, 24, 31, 37, 42];
function trace(strict: boolean) {
  const visited: number[] = [];
  let low = 0;
  let high = example.length - 1;
  const target = example[high];
  while (strict ? low < high : low <= high) {
    const mid = Math.floor((low + high) / 2);
    visited.push(mid);
    if (example[mid] === target) return { visited, found: true };
    if (example[mid] < target) low = mid + 1;
    else high = mid - 1;
  }
  return { visited, found: false };
}
const run = trace(true);

export function Home() {
  const [picked, setPicked] = useState<"yes" | "no" | null>(null);
  return (
    <main className="home">
      <section className="hero" aria-labelledby="hero-title">
        <h1 id="hero-title">Your code is the examiner</h1>
        <p className="lead">Paste any function. We change one line, you predict what happens, and your own code marks the answer.</p>
        <div className="go">
          <a className="pill" href="#/any">Defend any function</a>
          <a className="more" href="#/fix/saved">Start with a broken app</a>
        </div>
        <div className="stage">
          <div className="code" role="img" aria-label="Code. let high = list.length - 1; The next line, while (low <= high), becomes while (low < high). Then const mid = Math.floor((low + high) / 2);">
            <p>let high = list.length - 1;</p>
            <p className="line">while (low <span className="op">&lt;<span className="gone" aria-hidden="true">=</span></span> high) {"{"}</p>
            <p>  const mid = Math.floor((low + high) / 2);</p>
          </div>
        </div>
      </section>

      <section className="quiz" aria-labelledby="quiz-title">
        <h2 id="quiz-title">One line of your search changes. Does it still find the last item?</h2>
        <div className="answers" role="group" aria-label="Your answer">
          <button type="button" aria-pressed={picked === "yes"} onClick={() => setPicked("yes")}>Yes, it still finds it</button>
          <button type="button" aria-pressed={picked === "no"} onClick={() => setPicked("no")}>No, it misses the last item</button>
        </div>
        <ol className="items" aria-label="The items the changed search checks">
          {example.map((v, i) => {
            const seen = picked !== null && run.visited.includes(i);
            const last = i === example.length - 1;
            return <li key={v} className={last ? "missed" : seen ? "seen" : undefined}>{v}</li>;
          })}
        </ol>
        {picked !== null && (
          <p className="said" aria-live="polite">
            <b>{(picked === "no") === !run.found ? "Correct." : "Not this time."}</b>{" "}
            The loop now stops when low and high meet, so the last item is never checked.
          </p>
        )}
        <p className="note first">An example of what you are asked. Yours will use the code you wrote.</p>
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
          <h2 id="class-title">For a class</h2>
          <p className="lead">Students join with a class code and their name. You see who can explain the code they handed in.</p>
          <div className="go">
            <a className="pill" href="#/join">Join a class</a>
            <a className="pill" href="#/teach">Teach a class</a>
          </div>
        </div>
      </section>
    </main>
  );
}
