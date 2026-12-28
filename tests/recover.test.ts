import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { finished, getState, KEY, mutate, originals, sessionOf } from "../src/store";
import { ownRows } from "../src/proof";
import { Recover } from "../src/ui/Recover";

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
