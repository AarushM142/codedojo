import { finished, useStore } from "../store";
import { filtersOf, find, queryOf, startHere, type Filters } from "./find";
import { library } from "./items";
import { TOPICS } from "./types";

const LANGS = { js: "JavaScript", python: "Python" };
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Library({ query }: { query: URLSearchParams }) {
  const state = useStore();
  const filters = filtersOf(query);
  const done = (id: string) => finished(state.any[`lib ${id}`]?.rounds ?? []).length > 0;
  const shown = find(library, filters);
  const first = startHere(shown, library.some((i) => done(i.id)));
  // The address holds the choice, so a reload and the back button keep it. Replaced, so typing adds no history.
  const set = (next: Partial<Filters>) => {
    history.replaceState(null, "", `#/library${queryOf({ ...filters, ...next })}`);
    dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const choice = (name: "topic" | "level" | "lang", label: string, options: [string, string][]) => (
    <label>{label}
      <select aria-label={label} value={filters[name]} onChange={(e) => set({ [name]: e.target.value })}>
        <option value="">All</option>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );

  return (
    <main className="library">
      <h1>Practice library</h1>
      <p className="lede">Read a function, then predict what it does when one line changes. New here? Begin with a level 1 function.</p>
      <div className="filters">
        {choice("topic", "Topic", TOPICS.map((t) => [t, capital(t)]))}
        {choice("level", "Level", ["1", "2", "3"].map((l) => [l, `Level ${l}`]))}
        {choice("lang", "Language", Object.entries(LANGS))}
        <label>Search titles <input type="search" value={filters.q} onChange={(e) => set({ q: e.target.value })} /></label>
      </div>
      <p className="fine" role="status">{shown.length} of {library.length} functions</p>
      {!shown.length && <p>No function matches. <a href="#/library">Show all functions</a></p>}
      <ul className="library-list">
        {shown.map((i) => (
          <li key={i.id}>
            <a href={`#/library/${i.id}${queryOf(filters)}`}>{i.title}</a>
            <p>{i.about}</p>
            <small>{capital(i.topic)} · Level {i.level} · {LANGS[i.lang]}</small>
            {i.id === first && <b className="start">Start here</b>}
            {done(i.id) && <b className="done">Finished</b>}
          </li>
        ))}
      </ul>
    </main>
  );
}
