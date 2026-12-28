import { Component, type ReactNode } from "react";
import { saveFile } from "../proof";
import { getState, KEY, unsaved } from "../store";

/** The work as it would be stored. When the browser would not take it, only the page has the latest copy. */
const savedWork = () => { try { return unsaved() ? JSON.stringify(getState()) : localStorage.getItem(KEY); } catch { return null; } };
export const downloadWork = () => { const text = savedWork(); if (text) saveFile("code-dojo-saved-work.json", text, "application/json"); };

/** Without this, one error while drawing leaves an empty page. */
export class Recover extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: unknown) { return { error: error instanceof Error ? error : new Error(String(error)) }; }
  render() {
    if (!this.state.error) return this.props.children;
    const lost = unsaved(), saved = savedWork();
    return (
      <main className="defend">
        <h1>This page stopped working</h1>
        <p className="lede">{lost ? "Your latest work is not saved. Download it before you reload." : "Your saved work is still in this browser. Reload first."}</p>
        <p>{lost ? "Reloading or closing this page loses what was not saved." : "If this keeps happening, download a copy of your work, then go back to the home page."}</p>
        <p className="compile" role="alert">{this.state.error.message}</p>
        <div className="buttons">
          <button className="primary" onClick={() => location.reload()}>Reload</button>
          {saved && <button onClick={downloadWork}>Download my saved work</button>}
          <button onClick={() => { location.hash = "#/"; location.reload(); }}>Home</button>
        </div>
      </main>
    );
  }
}
