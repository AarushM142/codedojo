import { ItemPage } from "./ItemPage";
import { filtersOf, queryOf } from "./find";
import { library } from "./items";
import { Library } from "./Library";
import "./library.css";

/** `path` is what follows `#/library/`, and `query` what follows `?`. */
export default function LibraryArea({ path, query }: { path: string[]; query: URLSearchParams }) {
  if (!path[0]) return <Library query={query} />;
  const item = library.find((i) => i.id === path[0]);
  const back = `#/library${queryOf(filtersOf(query))}`;
  if (!item) return (
    <main className="defend"><h1>No such function</h1><p>The library has nothing at this address.</p><a className="button primary" href={back}>Back to the library</a></main>
  );
  return <ItemPage key={item.id} item={item} back={back} />;
}
