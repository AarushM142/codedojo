import { assert, type ProbeDef, type TestDef } from "../../runner/harness";

const maya = { userId: "maya" }, dev = { userId: "dev" };
const refused = (r: any) => r && (r.status === 403 || r.status === 404);
const stored = (c: any, id: string) => c.load("db").notes.find((n: any) => n.id === id)?.text;

export const tests: TestDef[] = [
  { id: "no-read", name: "Maya cannot open Dev’s private note", group: "symptom", async run(c) {
    await c.mount(); await c.type("#id", "n3"); await c.click("Open");
    const value = document.querySelector<HTMLInputElement>("#text")?.value ?? "";
    assert(!value.includes("4417") && !c.has("4417"), "Dev’s locker code is on Maya’s screen");
    assert(c.has("Server says 403") || c.has("Server says 404"), "The server should answer 403 or 404");
  } },
  { id: "no-write", name: "Maya cannot overwrite Dev’s private note", group: "symptom", async run(c) {
    const r = c.fn("server", "updateNote")(maya, "n3", "hacked");
    assert(stored(c, "n3") === "Locker code is 4417", "Dev’s stored note was changed by Maya");
    assert(refused(r), `The server answered ${r?.status}, expected 403 or 404`);
  } },
  { id: "own-notes", name: "Maya can still read and change her own note", group: "safety", async run(c) {
    assert(c.fn("server", "getNote")(maya, "n1")?.note?.text === "Buy oat milk", "Maya can no longer read her own note");
    const r = c.fn("server", "updateNote")(maya, "n1", "Buy tea");
    assert(r?.status === 200 && stored(c, "n1") === "Buy tea", "Maya can no longer change her own note");
  } },
  { id: "shared-read", name: "A shared note can be read by the person it is shared with", group: "safety", async run(c) {
    const r = c.fn("server", "getNote")(maya, "n4");
    assert(r?.status === 200 && r.note?.text === "Band practice at six", `Dev shared n4 with Maya, but the server answered ${r?.status}`);
  } },
  { id: "shared-no-write", name: "A shared note cannot be changed by the person it is shared with", group: "safety", async run(c) {
    const r = c.fn("server", "updateNote")(dev, "n2", "No trip");
    assert(stored(c, "n2") === "Trip plan: Goa in May", "Dev changed Maya’s note, though it was only shared for reading");
    assert(refused(r), `The server answered ${r?.status}, expected 403 or 404`);
  } },
  { id: "no-leak", name: "A refusal does not carry the note with it", group: "safety", async run(c) {
    const text = JSON.stringify([c.fn("server", "getNote")(maya, "n3"), c.fn("server", "updateNote")(maya, "n3", "x")]);
    assert(!text.includes("4417") && !text.includes("ownerId"), "The reply to Maya still contains Dev’s note");
    // The same rule for another person and note, so that blocking one particular id is not enough.
    const other = c.fn("server", "getNote")(dev, "n1");
    assert(refused(other) && !other.note, "Dev can open Maya’s private note");
    // And for people and notes that are not in the file at all.
    c.load("db").notes.push({ id: "n5", ownerId: "lee", sharedWith: [], text: "Lee’s diary" });
    const read = c.fn("server", "getNote")({ userId: "sam" }, "n5"), write = c.fn("server", "updateNote")({ userId: "sam" }, "n5", "x");
    assert(refused(read) && !read.note && refused(write) && stored(c, "n5") === "Lee’s diary", "A new user can open or change someone else’s private note");
    assert(c.fn("server", "getNote")({ userId: "lee" }, "n5")?.status === 200, "A new user cannot open their own note");
  } },
  { id: "other-errors", name: "Signed-out visitors get 401 and unknown notes get 404", group: "safety", async run(c) {
    const get = c.fn("server", "getNote"), put = c.fn("server", "updateNote");
    assert(get(null, "n1")?.status === 401 && put(null, "n1", "x")?.status === 401, "A signed-out visitor should get 401");
    assert(get(maya, "n99")?.status === 404 && put(maya, "n99", "x")?.status === 404, "An unknown note should get 404");
  } },
];

const code = ["200", "401", "403", "404"];
export const probes: ProbeDef[] = [
  { id: "status-read", prompt: "Dev is signed in and asks for Maya’s private note. Which status does your server send?",
    code: 'getNote({ userId: "dev" }, "n1").status', choices: code,
    run: async (c) => String(c.fn("server", "getNote")(dev, "n1")?.status) },
  { id: "status-shared-write", prompt: "Maya tries to change a note Dev shared with her. Which status does your server send?",
    code: 'updateNote({ userId: "maya" }, "n4", "Cancelled").status', choices: code,
    run: async (c) => String(c.fn("server", "updateNote")(maya, "n4", "Cancelled")?.status) },
  { id: "signed-out-missing", prompt: "Nobody is signed in, and the note does not exist. Which status does your server send?",
    code: 'getNote(null, "n99").status', choices: code,
    run: async (c) => String(c.fn("server", "getNote")(null, "n99")?.status) },
];
