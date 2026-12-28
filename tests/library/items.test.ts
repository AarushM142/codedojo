import { describe, expect, it } from "vitest";
import { library } from "../../src/library/items";
import { items as arrays } from "../../src/library/items/arrays";
import { items as conditions } from "../../src/library/items/conditions";
import { items as loops } from "../../src/library/items/loops";
import { items as numbers } from "../../src/library/items/numbers";
import { items as objects } from "../../src/library/items/objects";
import { items as recursion } from "../../src/library/items/recursion";
import { items as searching } from "../../src/library/items/searching";
import { items as sorting } from "../../src/library/items/sorting";
import { items as strings } from "../../src/library/items/strings";
import { TOPICS } from "../../src/library/types";
import { expected } from "./expected";

const files = { loops, conditions, arrays, strings, objects, recursion, searching, sorting, numbers };

/** Each call gets a fresh copy of the code, so one call cannot change what the next one sees. */
const run = (code: string, call: string): unknown => new Function(`"use strict";\n${code}\n;return (${call});`)();

describe("library items", () => {
  it("has ids that are unique and kebab-case", () => {
    const ids = library.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("has at least 40 items and at least 10 on each level", () => {
    expect(library.length).toBeGreaterThanOrEqual(40);
    for (const level of [1, 2, 3]) expect(library.filter((i) => i.level === level).length).toBeGreaterThanOrEqual(10);
  });

  it("keeps each topic in its own file, and the index holds all of them", () => {
    expect(Object.keys(files).sort()).toEqual([...TOPICS].sort());
    for (const [topic, items] of Object.entries(files)) {
      expect(items.length).toBeGreaterThan(0);
      for (const item of items) expect(item.topic, item.id).toBe(topic);
    }
    expect(new Set(library)).toEqual(new Set(Object.values(files).flat()));
    expect(library.length).toBe(Object.values(files).flat().length);
  });

  it("has every field filled in, within the limits", () => {
    for (const item of library) {
      for (const text of [item.title, item.about, item.code, item.lesson]) expect(text.trim(), item.id).not.toBe("");
      expect(item.lang, item.id).toBe("js");
      expect([1, 2, 3], item.id).toContain(item.level);
      expect(item.code.length, item.id).toBeLessThanOrEqual(6000);
      expect(item.code, item.id).not.toMatch(/\b(import|require|async|await|Promise|Date|random|performance|crypto|setTimeout)\b/);
      expect(item.calls.length, item.id).toBeGreaterThanOrEqual(2);
      expect(item.calls.length, item.id).toBeLessThanOrEqual(5);
      expect(new Set(item.calls).size, item.id).toBe(item.calls.length);
      for (const call of item.calls) expect(call.length, item.id).toBeLessThanOrEqual(200);
    }
  });

  it("has a written result for every item and none left over", () => {
    expect(Object.keys(expected).sort()).toEqual(library.map((i) => i.id).sort());
  });

  it.each(library.map((i) => [i.id, i] as const))("%s gives the written results", (id, item) => {
    expect(item.calls.map((call) => run(item.code, call))).toStrictEqual(expected[id]);
  });
});
