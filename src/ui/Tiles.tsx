import type { ChallengeMeta } from "../types";
import { challenges } from "../challenges";
import { useStore } from "../store";
import { Stars } from "./bits";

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
              <h3>{c.title}</h3>
              <q>{c.report}</q>
              <span className="facts">
                {c.topic} · About {c.minutes} minutes · Difficulty {c.difficulty} out of 10
              </span>
              <span className="tile-foot">
                <Stars n={s?.stars ?? 0} />
                <span className="more">{!s ? "Start" : s.stars === 3 ? "Open again" : "Continue"}</span>
              </span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
