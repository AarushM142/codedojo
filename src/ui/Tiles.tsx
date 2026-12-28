import type { ReactNode } from "react";
import type { ChallengeMeta } from "../types";
import { challenges } from "../challenges";
import { useStore } from "../store";
import { Stars } from "./bits";

// The picture on each tile is decoration. It is hidden from screen readers, so the link keeps its name.
const pictures: Record<string, ReactNode> = {
  saved: (
    <div className="ui"><div className="row"><span>Display name</span><b>admin</b></div><div className="row"><span className="chip">Saved!</span><small>before refresh</small></div><div className="row"><span className="hot">old name</span><small>after refresh</small></div></div>
  ),
  cart: (
    <div className="ui"><div className="row"><span>Tea</span><span className="chip">Add 3</span></div><div className="row"><small>In the basket</small><span className="hot">1</span></div></div>
  ),
  notes: (
    <div className="ui"><div className="row"><small>Open note</small><code>n3</code></div><div className="row"><span className="hot">Someone else’s note</span><span className="chip">Open</span></div></div>
  ),
};

/** One tile per broken app, shared by Home and Practise. */
export function Tiles() {
  const state = useStore();
  return (
    <ol className="tiles">
      {challenges.map((c: ChallengeMeta) => {
        const s = state.sessions[c.id];
        return (
          <li key={c.id}>
            <a href={`#/fix/${c.id}`} className="tile">
              <div className="pic" aria-hidden="true">{pictures[c.id]}</div>
              <div className="tile-text">
                <h3>{c.title}</h3>
                <q>{c.report}</q>
                <span className="facts">
                  {c.topic} · About {c.minutes} minutes · Difficulty {c.difficulty} out of 10
                </span>
                <span className="tile-foot">
                  <Stars n={s?.stars ?? 0} />
                  <span className="more">{!s ? "Start" : s.stars === 3 ? "Open again" : "Continue"}</span>
                </span>
              </div>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
