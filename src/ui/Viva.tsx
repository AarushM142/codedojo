import type { SnippetLine } from "../types";
import { Snippet } from "./bits";
import type { Sheet } from "./contract";

/** Only the lines around the change, so each student fits on one page. */
function near(lines: SnippetLine[]): SnippetLine[] {
  const at = lines.findIndex((l) => l.type !== "ctx");
  return at < 0 ? lines : lines.slice(Math.max(0, at - 3), at + 5);
}

/** One printed page for each student: what they got wrong, what they said, and what the code did. */
export function Viva({ sheets, back }: { sheets: Sheet[]; back(): void }) {
  return (
    <main className="viva">
      <div className="toolbar noprint">
        <button onClick={back}>Back to the class</button>
        <button className="primary" onClick={() => print()}>Print {sheets.length === 1 ? "this page" : `${sheets.length} pages`}</button>
      </div>
      {sheets.map((s) => (
        <article key={s.key} className="sheet">
          <header>
            <h1>{s.name}{s.tag && <span className="tag">{s.tag}</span>}</h1>
            <p>{s.work}. <strong>{s.label}.</strong> {s.action}.</p>
            {s.notes.length > 0 && <ul>{s.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          </header>
          {!s.score && <p>No finished round to ask about. Ask them to defend the code first.</p>}
          {s.score && <p>{s.score}</p>}
          {s.score && !s.missed.length && <p>Nothing was missed in the first round.</p>}
          {s.missed.map((m) => (
            <section key={m.n}>
              <h2>Question {m.n}. {m.prompt}</h2>
              <Snippet lines={near(m.snippet)} file={m.file} />
              <dl>
                <div><dt>They said</dt><dd>{m.said}</dd></div>
                <div><dt>What happened</dt><dd>{m.happened}</dd></div>
                <div className="notes"><dt>Ask why. Their answer now:</dt><dd /></div>
              </dl>
            </section>
          ))}
        </article>
      ))}
    </main>
  );
}
