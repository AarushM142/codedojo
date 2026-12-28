import type { Row } from "../proof";
import type { SnippetLine } from "../types";
import { actionOf } from "../proof";
import { Snippet } from "./bits";

/** Only the lines around the change, so each student fits on one page. */
function near(lines: SnippetLine[]): SnippetLine[] {
  const at = lines.findIndex((l) => l.type !== "ctx");
  return at < 0 ? lines : lines.slice(Math.max(0, at - 3), at + 5);
}

/** One page for each student: what they got wrong, what they said, and what the code did. */
export function Viva({ rows, back }: { rows: Row[]; back(): void }) {
  return (
    <main className="viva">
      <div className="toolbar noprint">
        <button onClick={back}>Back to the class</button>
        <button className="primary" onClick={() => print()}>Print {rows.length === 1 ? "this page" : `${rows.length} pages`}</button>
      </div>
      {rows.map((r) => {
        const missed = r.first?.answers.map((a, i) => ({ ...a, n: i + 1 })).filter((a) => !a.right) ?? [];
        return (
          <article key={r.id} className="sheet">
            <header>
              <h1>{r.proof.name || "No name given"}{r.proof.sample && <span className="tag">Sample</span>}</h1>
              <p>{r.proof.title}. <strong>{r.verdict.label}.</strong> {actionOf(r)}.</p>
              {[...r.facts.signals, ...r.problems].length > 0 && <ul>{[...r.facts.signals, ...r.problems].map((s) => <li key={s}>{s}</li>)}</ul>}
            </header>
            {!r.first && <p>No finished round to ask about. Ask them to defend the code first.</p>}
            {r.first && !missed.length && <p>Nothing was missed in the first round.</p>}
            {missed.map((a) => (
              <section key={a.n}>
                <h2>Question {a.n}. {a.prompt}</h2>
                <Snippet lines={near(a.snippet)} file={a.file} />
                <dl>
                  <div><dt>They said</dt><dd>{a.timedOut ? "Ran out of time" : a.said.join("; ")}</dd></div>
                  <div><dt>What happened</dt><dd>{a.correct.join("; ")}</dd></div>
                  <div className="notes"><dt>Ask why. Their answer now:</dt><dd /></div>
                </dl>
              </section>
            ))}
          </article>
        );
      })}
    </main>
  );
}
