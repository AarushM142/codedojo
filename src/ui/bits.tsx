import type { SnippetLine } from "../types";

export function Stars({ n, big }: { n: number; big?: boolean }) {
  return (
    <span className={big ? "stars big" : "stars"} role="img" aria-label={`${n} of 3 stars`}>
      {[1, 2, 3].map((i) => (
        <svg key={i} viewBox="0 0 24 24" className={i <= n ? "on" : ""} aria-hidden="true">
          <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.3l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" />
        </svg>
      ))}
    </span>
  );
}

export function Snippet({ lines, file }: { lines: SnippetLine[]; file?: string }) {
  const indent = Math.min(...lines.filter((l) => l.text.trim()).map((l) => /^\s*/.exec(l.text)![0].length));
  return (
    <figure className="snippet">
      {file && <figcaption>{file}</figcaption>}
      <pre tabIndex={0}>
        {lines.map((l, i) => (
          <span key={i} className={`line ${l.type}`}>
            <i aria-hidden="true">{l.type === "add" ? "+" : l.type === "del" ? "−" : " "}</i>
            <span className="sr">{l.type === "add" ? "added: " : l.type === "del" ? "removed: " : ""}</span>
            {l.text.slice(Number.isFinite(indent) ? indent : 0) || " "}
            {"\n"}
          </span>
        ))}
      </pre>
    </figure>
  );
}
