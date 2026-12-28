import { useState } from "react";
import { browserExecutor } from "../engine/browser";
import { makeRound, reasonText } from "../engine/core";
import { finished, mutate, openElsewhere, useStore, type AnyWork } from "../store";
import type { Question } from "../types";
import { Snippet } from "../ui/bits";
import { Round } from "../ui/Round";
import type { LibraryItem } from "./types";

const FILE = "code.ts";

/** `back` is the address of the list, with the filters the visitor came from. */
export function ItemPage({ item, back }: { item: LibraryItem; back: string }) {
  const state = useStore();
  const [going, setGoing] = useState(false);
  const [spent, setSpent] = useState(false);
  const work = `lib ${item.id}`;
  const done = finished(state.any[work]?.rounds ?? []).length > 0;

  const ask = async (asked: string[]): Promise<Question[]> => {
    const r = await makeRound(browserExecutor, { lang: item.lang, code: item.code, calls: item.calls }, asked);
    if (r.kind === "full") return r.questions;
    // The shared "used up" text says to change the code, which nobody can do with a library function.
    if (asked.length) {
      setSpent(true);
      throw new Error("All the questions for this function are used up. Questions are never asked twice.");
    }
    throw new Error(reasonText(r.kind === "none" ? r.reason : "too_simple", { calls: item.calls.length, fixedCalls: true }));
  };

  /** Stored like a pasted function, so the round, the history and the handed-in file work the same way. */
  function begin() {
    mutate((s) => {
      const now: AnyWork = { title: item.title, calls: item.calls, files: { [FILE]: item.code }, rounds: s.any[work]?.rounds ?? [] };
      return { any: { ...s.any, [work]: now } };
    });
    setGoing(true);
  }

  // The same rule as the other practice pages: an open round elsewhere hides the code here.
  if (openElsewhere(state)) return (
    <main className="defend"><h1>A prediction round is open</h1><p>Finish the round in your other tab, or close that tab, then reload this page.</p><a className="button" href={back}>Back to the library</a></main>
  );

  if (going) return (
    <Round work={{ any: work }} files={{ [FILE]: item.code }} calls={item.calls} stars={false} title={item.title}
      lede={`${item.about} You have 90 seconds for each of the questions.`} build={ask}
      back={<>
        <button onClick={() => setGoing(false)}>Back to the code</button>
        {spent && <a className="button primary" href={back}>Choose another function</a>}
      </>}
      after={<section className="lesson"><h2>The lesson</h2><p>{item.lesson}</p><p><a href={back}>Back to the library</a></p></section>} />
  );

  return (
    <main className="defend library-item">
      <p><a href={back}>Back to the library</a></p>
      <h1>{item.title}</h1>
      <p className="lede">{item.about}</p>
      {done && <p><b className="done">Finished</b></p>}
      <Snippet lines={item.code.split("\n").map((text) => ({ type: "ctx" as const, text }))} />
      <h2>Example calls</h2>
      <ul>{item.calls.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      <div className="buttons"><button className="primary" onClick={begin}>Take a round</button></div>
    </main>
  );
}
