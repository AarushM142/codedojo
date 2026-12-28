import { describe, expect, it } from "vitest";
import { challenges, clean, unixLines } from "../src/challenges";
import { suites } from "../src/challenges/suites";
import { runSuite } from "../src/runner/harness";
import { buildRound, changeCandidates, rebuild, undoCandidates } from "../src/runner/defence";
import { changedLines, hunksOf, revertHunk } from "../src/diff";
import { compile } from "../src/runner/compile";
import type { FileMap, Question } from "../src/types";

const solutionFiles = import.meta.glob("../src/challenges/*/solution/*", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const buggy = (id: string): FileMap => Object.fromEntries(challenges.find((c) => c.id === id)!.files.map((f) => [f.name, f.source]));
const solved = (id: string): FileMap => ({
  ...buggy(id),
  ...Object.fromEntries(Object.entries(solutionFiles).filter(([p]) => p.includes(`/${id}/`)).map(([p, s]) => [p.split("/").pop()!, unixLines(s)])),
});
const swap = (files: FileMap, file: string, from: string, to: string): FileMap => {
  expect(files[file]).toContain(from);
  return { ...files, [file]: files[file].replace(from, to) };
};
const fails = async (id: string, files: FileMap) => {
  const r = await runSuite(files, suites[id].tests);
  expect(r.compileError).toBeUndefined();
  return r.results.filter((t) => !t.pass).map((t) => t.id);
};
const round = (id: string, current: FileMap, asked: string[] = []) => buildRound({
  original: buggy(id), current, asked, ...suites[id],
  editable: challenges.find((c) => c.id === id)!.files.filter((f) => f.editable).map((f) => f.name),
});

// Fixes that work but are written differently from the reference.
const alternative: Record<string, FileMap> = {
  saved: { ...buggy("saved"), "App.tsx": buggy("saved")["App.tsx"]
    .replace("async function handleSave() {", "function handleSave() {")
    .replace(/    try \{[\s\S]*?\n    \}\n  \}/, `    saveProfile({ name: draft }).then(
      (profile) => {
        setSavedName(profile.name);
        setError(null);
        setStatus("saved");
      },
      (reason) => {
        setError(reason.message);
        setStatus("idle");
      },
    );
  }`) },
  cart: swap(swap(buggy("cart"), "App.tsx", `    for (let i = 0; i < count; i++) {
      // Work out the next cart, then store it.
      setCart(addItem(cart, product));
    }`, `    let next = cart;
    for (let i = 0; i < count; i++) next = addItem(next, product);
    setCart(next);`), "cart.ts", `    line.qty = line.qty + 1;
    return cart;`, `    const copy = structuredClone(cart);
    copy.find((item) => item.id === product.id)!.qty += 1;
    return copy;`),
  notes: swap(swap(buggy("notes"), "server.ts", "  // Send it back.\n", `  if (!listNotes(session).includes(note)) return { status: 404, error: "No such note." };\n`),
    "server.ts", "  // Store the new text", `  if (note.ownerId !== session.userId) return { status: 404, error: "No such note." };\n  // Store the new text`),
};

const expectedBuggyFailures: Record<string, string[]> = {
  saved: ["no-false-saved", "shows-reason", "greeting-honest", "error-clears", "locks-button"],
  cart: ["add-three", "add-again", "no-mutation", "totals", "remove"],
  notes: ["no-read", "no-write", "shared-no-write", "no-leak"],
};

/** Re-derives an answer without the question builder: applies the shown snippet to the code and runs the checks. */
async function independentAnswer(id: string, current: FileMap, q: Question) {
  const plain = (types: string[]) => q.snippet.filter((l) => types.includes(l.type)).map((l) => l.text).join("\n");
  const source = current[q.file!];
  const before = plain(["ctx", "del"]);
  expect(source.split(before).length, "the snippet appears exactly once").toBe(2);
  const failed = await fails(id, { ...current, [q.file!]: source.replace(before, () => plain(["ctx", "add"])) });
  return failed.length ? failed : ["none"];
}

for (const { id } of challenges) {
  describe(id, () => {
    it("the broken app fails its symptom checks and hidden checks", async () => {
      const failed = await fails(id, buggy(id));
      expect(failed).toEqual(expectedBuggyFailures[id]);
      const groups = suites[id].tests.filter((t) => failed.includes(t.id)).map((t) => t.group);
      expect(groups.filter((g) => g === "symptom").length).toBe(suites[id].tests.filter((t) => t.group === "symptom").length);
      expect(groups).toContain("safety");
    });
    it("the reference solution passes everything", async () => expect(await fails(id, solved(id))).toEqual([]));
    it("a differently written fix passes everything", async () => expect(await fails(id, alternative[id])).toEqual([]));

    for (const [label, code] of [["reference", solved(id)], ["alternative", alternative[id]]] as const) {
      it(`prediction answers match an independent run (${label} fix)`, async () => {
        const asked: string[] = [];
        for (let n = 1; n <= 4; n++) {
          let qs: Question[];
          try { qs = await round(id, code, asked); } catch (e) {
            expect((e as Error).message).toContain("no new questions left");
            expect(n).toBeGreaterThan(1);
            break;
          }
          expect(qs).toHaveLength(3);
          // No question is ever asked twice about the same code.
          expect(new Set([...asked, ...qs.map((q) => q.id)]).size).toBe(asked.length + 3);
          asked.push(...qs.map((q) => q.id));
          if (n === 1) {
            expect(qs[0].kind).toBe("undo");
            const again = await rebuild({ original: buggy(id), current: code, editable: Object.keys(code), ...suites[id] }, [...qs.map((q) => q.id), "undo:made-up"]);
            expect(again.map((q) => q?.answer)).toEqual([...qs.map((q) => q.answer), undefined]);
          }
          for (const q of qs) {
            expect(q.answer.length).toBeGreaterThan(0);
            for (const a of q.answer) expect(q.options.map((o) => o.id)).toContain(a);
            if (q.kind !== "probe") expect([...q.answer].sort()).toEqual((await independentAnswer(id, code, q)).sort());
          }
        }
      });
    }
  });
}

describe("predictions follow the student's code, not the reference", () => {
  it("403 and 404 fixes get different right answers", async () => {
    const a = (await round("notes", solved("notes"))).at(-1)!, b = (await round("notes", alternative.notes)).at(-1)!;
    expect(a.id).toBe(b.id);
    expect([a.answer, b.answer]).toEqual([["403"], ["404"]]);
  });
  it("hand-worked answers", async () => {
    // Undoing only the await brings back every symptom of the missing wait.
    const noAwait = undoCandidates(buggy("saved"), solved("saved")).find((c) => c.snippet.some((l) => l.type === "del" && l.text.includes("await")))!;
    expect(await fails("saved", noAwait.files)).toEqual(expectedBuggyFailures.saved);
    // Undoing only setError(null) breaks one check.
    const noClear = undoCandidates(buggy("saved"), solved("saved")).find((c) => c.snippet.some((l) => l.text.includes("setError(null)")))!;
    expect(await fails("saved", noClear.files)).toEqual(["error-clears"]);
  });
  it("partial fixes fail", async () => {
    expect(await fails("saved", swap(buggy("saved"), "App.tsx", "      saveProfile(", "      await saveProfile("))).toEqual(["error-clears"]);
    expect(await fails("cart", { ...solved("cart"), "cart.ts": buggy("cart")["cart.ts"] })).toContain("add-again");
    expect(await fails("cart", { ...solved("cart"), "App.tsx": buggy("cart")["App.tsx"] })).toContain("add-three");
    // Copying the read rule into update lets readers write.
    expect(await fails("notes", swap(solved("notes"), "server.ts", `  if (note.ownerId !== session.userId) {\n    return { status: 403, error: "Only`, `  if (note.ownerId !== session.userId && !note.sharedWith.includes(session.userId)) {\n    return { status: 403, error: "Only`))).toEqual(["shared-no-write"]);
  });
});

describe("fixes written only for the checks fail", () => {
  it("saved: a list of refused names on the page", async () => {
    const files = swap(buggy("saved"), "App.tsx", "      saveProfile({ name: draft });", `      await new Promise((r) => setTimeout(r, 5));
      if (draft === "admin" || draft === "root") throw new Error("That name is reserved.");
      setError(null);
      saveProfile({ name: draft }).catch(() => {});`);
    expect(await fails("saved", files)).toEqual(["greeting-honest"]);
  });
  it("cart: a copy made only for the products in the shop", async () => {
    const files = swap(solved("cart"), "cart.ts", "    return cart.map(", `    if (product.id !== "tea" && product.id !== "mug") { line.qty += 1; return cart; }
    return cart.map(`);
    expect(await fails("cart", files)).toEqual(["no-mutation"]);
  });
  it("notes: a list of blocked notes", async () => {
    const block = `  if ((id === "n3" && session.userId === "maya") || (id === "n1" && session.userId === "dev")) return { status: 403, error: "No." };\n`;
    const files = swap(buggy("notes"), "server.ts", "  // Send it back.\n", block);
    files["server.ts"] = files["server.ts"].replace("  // Store the new text", `${block}  if (id === "n2" && session.userId === "dev") return { status: 403, error: "No." };\n  // Store the new text`);
    expect(await fails("notes", files)).toEqual(["no-leak"]);
  });
});

const nameOf = (id: string, test: string) => suites[id].tests.find((t) => t.id === test)!.name;

describe("the reason after a practice answer (AC-7.1)", () => {
  it("undo: names the check that fails and what the code did", async () => {
    const [q] = await round("saved", solved("saved"));
    expect(q.kind).toBe("undo");
    expect(q.why).toEqual([
      expect.stringMatching(/^The checks were run with this change of yours undone\. (1 check|\d+ checks) failed\.$/),
      `${q.answer.length === 1 ? "It was" : "The first was"} “${nameOf("saved", q.answer[0])}”: ${q.evidence[0].slice(nameOf("saved", q.answer[0]).length + 2).replace(/\.?$/, ".")}`,
    ]);
  });
  it("change: keeps the sentence about the edit and adds what the run showed", async () => {
    const q = (await round("saved", solved("saved"))).find((x) => x.kind === "change")!;
    expect(q.why).toHaveLength(3);
    expect(q.why![1]).toMatch(/^The checks were run with the changed line\./);
    expect(q.why![2]).toContain(`“${nameOf("saved", q.answer[0])}”: `);
  });
  it("probe: says what the run of the scenario gave", async () => {
    for (const [id, how] of [["cart", "The code above was run"], ["saved", "The steps in the question were carried out"]] as const) {
      const q = (await round(id, solved(id))).find((x) => x.kind === "probe")!;
      expect(q.why).toEqual([`${how} against your code as it is, with nothing changed.`, `Result: ${q.answer[0]}. That is the right answer for your version.`]);
    }
  });
  it("a change that no check notices says so", async () => {
    const files = swap(solved("saved"), "App.tsx", "export default function", "const spare = 1 + 1;\nexport default function");
    const q = (await rebuild({ original: buggy("saved"), current: files, editable: ["App.tsx"], ...suites.saved }, ["change:App.tsx:const spare = 1 + 1;#1:5"]))[0]!;
    expect(q.answer).toEqual(["none"]);
    expect(q.why!.at(-1)).toBe("Every check still passed, so none of them notices this difference.");
  });
});

describe("engine", () => {
  it("an unusual result is not always the last option", async () => {
    const places = [];
    for (const error of ["No.", "Not yours.", "Refused.", "Go away.", "Private.", "Closed."]) {
      const files = { ...solved("notes") };
      files["server.ts"] = files["server.ts"].replace('status: 403, error: "This note is not yours."', `status: 418, error: "${error}"`);
      const q = (await rebuild({ original: buggy("notes"), current: files, editable: ["server.ts"], ...suites.notes }, ["probe:status-read"]))[0]!;
      expect(q.answer).toEqual(["418"]);
      expect(q.options).toHaveLength(5);
      places.push(q.options.findIndex((o) => o.id === "418"));
    }
    expect(new Set(places).size).toBeGreaterThan(1);
  });
  it("Windows line endings do not count as changes", () => {
    for (const c of challenges) {
      const windows = clean({ ...c, files: c.files.map((f) => ({ ...f, source: f.source.replace(/\n/g, "\r\n") })) });
      expect(changedLines(Object.fromEntries(windows.files.map((f) => [f.name, f.source])), buggy(c.id))).toBe(0);
    }
  });
  it("ignores edits that only touch comments", () => {
    const now = swap(solved("saved"), "App.tsx", "// Runs when Save is pressed.", "// my note");
    expect(undoCandidates(buggy("saved"), now)).toHaveLength(2);
    expect(changeCandidates(buggy("saved"), now, ["App.tsx"]).every((c) => !/^\s*\/\//.test(c.snippet.find((l) => l.type === "del")!.text))).toBe(true);
  });
  it("reverting every hunk in turn restores that part of the original", () => {
    const a = "1\n2\n3\n4\n5\n", b = "1\nX\n3\n4\nY\nZ\n";
    expect(hunksOf("f", a, b)).toHaveLength(2);
    expect(revertHunk(a, b, 0)).toBe("1\n2\n3\n4\nY\nZ\n");
    expect(revertHunk(a, b, 1)).toBe("1\nX\n3\n4\n5\n");
    expect(changedLines({ f: a }, { f: b })).toBe(3);
  });
  it("stops an endless loop", async () => {
    const r = await fails("cart", swap(solved("cart"), "App.tsx", "i < count; i++", "true; i++"));
    expect(r).toContain("add-three");
  });
  it("reports a syntax error with the file name", () => expect(() => compile("App.tsx", "const = 3")).toThrow(/App\.tsx/));
});
