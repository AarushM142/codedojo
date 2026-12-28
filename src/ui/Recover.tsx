import { Component, type ReactNode } from "react";
import { saveFile } from "../proof";
import { KEY } from "../store";

/** Without this, one error while drawing leaves an empty page. */
export class Recover extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: unknown) { return { error: error instanceof Error ? error : new Error(String(error)) }; }
  render() {
    if (!this.state.error) return this.props.children;
    const saved = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
    return (
      <main className="defend">
        <h1>This page stopped working</h1>
        <p className="lede">Your saved work is still in this browser. Reload first.</p>
        <p>If this keeps happening, download a copy of your work, then go back to the home page.</p>
        <p className="compile" role="alert">{this.state.error.message}</p>
        <div className="buttons">
          <button className="primary" onClick={() => location.reload()}>Reload</button>
          {saved && <button onClick={() => saveFile("code-dojo-saved-work.json", saved, "application/json")}>Download my saved work</button>}
          <button onClick={() => { location.hash = "#/"; location.reload(); }}>Home</button>
        </div>
      </main>
    );
  }
}
