import { Tiles } from "./Tiles";

export function Practise() {
  return (
    <main className="practise">
      <h1>Practise</h1>
      <section className="own" aria-labelledby="own-title">
        <h2 id="own-title">Your own function</h2>
        <p>Paste a function you wrote or one an AI tool wrote. We change one line and you predict the result.</p>
        <a className="button primary" href="#/any">Defend any function</a>
      </section>
      <section aria-labelledby="broken-title">
        <h2 id="broken-title">Broken apps</h2>
        <p>Repair the reported problem, then defend the repair.</p>
        <Tiles />
      </section>
    </main>
  );
}
