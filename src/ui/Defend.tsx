import { useState } from "react";
import type { ChallengeMeta, Question } from "../types";
import { runJob } from "../sandbox";
import { allPass, originals, sameFiles, sessionOf } from "../store";
import { Round } from "./Round";

export function Defend({ challenge: c }: { challenge: ChallengeMeta }) {
  const [files] = useState(() => sessionOf(c.id).files);
  const [allowed] = useState(() => { const s = sessionOf(c.id); return allPass(s.last) && sameFiles(s.lastFiles, s.files); });
  if (!allowed) return (
    <main className="defend"><h1>Not ready to defend yet</h1><p>Every check has to pass on your latest code first.</p><a className="button primary" href={`#/fix/${c.id}`}>Back to the code</a></main>
  );
  return (
    <Round work={{ app: c.id }} files={files} stars title="Defend your fix"
      lede="Three questions about the code you just wrote. You have 90 seconds for each. Say what will happen, then see what does."
      build={(asked) => runJob<Question[]>({ type: "round", challenge: c.id, files, original: originals(c.id), editable: c.files.filter((f) => f.editable).map((f) => f.name), asked })}
      back={<a className="button" href={`#/fix/${c.id}`}>Back to the code</a>}
      after={<><h2>What to take away</h2><p>{c.lesson}</p></>} />
  );
}
