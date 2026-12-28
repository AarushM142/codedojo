import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finished, getState, KEY, mutate, originals, sessionOf, updateSession } from "../src/store";
import { ownRows } from "../src/proof";
import { Recover } from "../src/ui/Recover";
import { StorageNotice } from "../src/ui/StorageNotice";

vi.mock("../src/sandbox", () => ({ runJob: () => { throw new Error("not used here"); } }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => localStorage.clear());
/** What the app makes of this saved text. */
const load = (raw: string) => { localStorage.setItem(KEY, raw); mutate(() => ({})); return getState(); };

describe("saved work that is damaged", () => {
  it.each(["null", "[]", "7", '{"sessions":null,"any":null,"drafts":null}', '{"sessions":[],"open":{}}', '{"sessions":{"saved":null,"gone":{"files":{}}},"any":{"own 1":"x"},"drafts":{"own":4}}', '{"sessions":{"saved":{"files":null,"rounds":[null,{}],"events":3,"last":{}}}}'])("%s can still be drawn", (raw) => {
    const s = load(raw);
    for (const x of Object.values(s.sessions)) { expect(x.files).toEqual(originals("saved")); expect(finished(x.rounds)).toEqual([]); }
    expect(() => ownRows(s)).not.toThrow();
    expect(sessionOf("saved").files["App.tsx"]).toBe(originals("saved")["App.tsx"]);
  });
  it("one bad entry does not take the good ones with it", () => {
    const good = { ...sessionOf("cart"), hints: 2, files: { ...originals("cart"), "cart.ts": "// mine" } };
    const s = load(JSON.stringify({ name: "Asha", sessions: { cart: good, saved: null }, drafts: { own: { code: "let a", calls: "a" } } }));
    expect(s.sessions.cart).toEqual(good);
    expect(s.name).toBe("Asha");
    expect(s.drafts.own).toEqual({ code: "let a", calls: "a" });
  });
  it("text that cannot be read is kept before it is written over", () => {
    load('{"sessions":{"saved"');
    expect(localStorage.getItem(`${KEY}.damaged`)).toBe('{"sessions":{"saved"');
  });
});

it("an error while drawing shows a way back instead of an empty page", () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  const host = document.createElement("div"), root = createRoot(host);
  const Broken = () => { throw new Error("lost its files"); };
  act(() => root.render(createElement(Recover, null, createElement(Broken))));
  expect(host.textContent).toContain("This page stopped working");
  expect(host.textContent).toContain("lost its files");
  act(() => root.unmount());
  quiet.mockRestore();
});

describe("storage that is full", () => {
  const fill = () => vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
  /** Draws the node and returns it with what each press of a download button saves. */
  const draw = (node: ReturnType<typeof createElement>) => {
    const host = document.createElement("div"), root = createRoot(host), files: Blob[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    URL.createObjectURL = (b) => { files.push(b as Blob); return "blob:x"; };
    URL.revokeObjectURL = () => {};
    act(() => root.render(node));
    const press = async () => {
      act(() => [...host.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Download"))!.click());
      return JSON.parse(await files.at(-1)!.text());
    };
    return { host, root, press };
  };
  const type = (text: string) => act(() => updateSession("saved", (s) => ({ files: { ...s.files, "App.tsx": text } })));
  afterEach(() => { vi.restoreAllMocks(); mutate(() => ({})); });

  it("the student is told, and the download holds the work that could not be saved", async () => {
    const { host, root, press } = draw(createElement(StorageNotice));
    type("// saved");
    expect(host.textContent).toBe("");
    const full = fill();
    type("// only in memory");
    expect(host.querySelector('[role="alert"]')!.textContent).toContain("not saved");
    expect((await press()).sessions.saved.files["App.tsx"]).toBe("// only in memory");
    full.mockRestore();
    type("// saved again");
    expect(host.textContent).toBe("");
    act(() => root.unmount());
  });
  it("after a crash, the page does not promise the work is saved, and offers the newer copy", async () => {
    type("// old copy");
    fill();
    type("// only in memory");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = () => { throw new Error("lost its files"); };
    const { host, root, press } = draw(createElement(Recover, null, createElement(Broken)));
    expect(host.textContent).not.toContain("still in this browser");
    expect((await press()).sessions.saved.files["App.tsx"]).toBe("// only in memory");
    act(() => root.unmount());
  });
  it("says so when another tab has saved since, and keeps both copies", async () => {
    const { host, root, press } = draw(createElement(StorageNotice));
    type("// saved");
    const full = fill();
    type("// only in memory");
    full.mockRestore();
    const other = JSON.parse(localStorage[KEY]);
    other.drafts.own = { code: "from the other tab", calls: "" };
    localStorage[KEY] = JSON.stringify(other);
    act(() => { dispatchEvent(new StorageEvent("storage", { key: KEY })); });
    expect(host.textContent).toContain("Another tab has saved");
    type("// still typing");
    expect(localStorage[KEY]).toBe(JSON.stringify(other));
    expect((await press()).sessions.saved.files["App.tsx"]).toBe("// still typing");
    act(() => root.unmount());
  });
});
