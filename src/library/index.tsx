/** Stub until Lane B builds the library. `path` is what follows `#/library/`, and `query` what follows `?`. */
export default function Library({ path, query }: { path: string[]; query: URLSearchParams }) {
  void path; void query;
  return (
    <main className="defend">
      <h1>The library is not ready yet</h1>
      <p>Try the <a href="#/">practice apps</a> in the meantime.</p>
    </main>
  );
}
