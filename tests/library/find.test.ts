import { expect, test } from "vitest";
import { filtersOf, find, startHere } from "../../src/library/find";
import type { LibraryItem } from "../../src/library/types";

const item = (id: string, over: Partial<LibraryItem>): LibraryItem => ({ id, title: id, topic: "loops", level: 1, lang: "js", about: "", code: "", calls: [], lesson: "", ...over });
const items = [
  item("hard", { title: "Binary Search", topic: "searching", level: 3 }),
  item("easy", { title: "Sum a list" }),
  item("py", { title: "Search a word", topic: "searching", level: 2, lang: "python" }),
];
const ids = (query: string) => find(items, filtersOf(new URLSearchParams(query))).map((i) => i.id);

test("no filter shows everything, easiest first", () => expect(ids("")).toEqual(["easy", "py", "hard"]));
test("filters by topic, level and language", () => {
  expect(ids("topic=searching")).toEqual(["py", "hard"]);
  expect(ids("level=3")).toEqual(["hard"]);
  expect(ids("lang=python")).toEqual(["py"]);
  expect(ids("topic=searching&lang=js")).toEqual(["hard"]);
});
test("searches titles without regard to case or outer spaces", () => expect(ids("q=%20SEARCH%20")).toEqual(["py", "hard"]));
test("a filter value that does not exist is ignored", () => expect(ids("topic=nope&level=9&lang=cobol")).toEqual(["easy", "py", "hard"]));
test("Start here is a level 1 item, and only for someone who has finished nothing", () => {
  expect(startHere(find(items, filtersOf(new URLSearchParams())), false)).toBe("easy");
  expect(startHere(items, true)).toBeUndefined();
  expect(startHere([items[0]], false)).toBeUndefined();
});
