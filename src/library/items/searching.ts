import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "book-shelf-side",
    title: "Which side of the markers",
    topic: "searching",
    level: 1,
    lang: "js",
    about: "Says where a book number falls compared with two shelf markers.",
    code: `function whichShelf(book, marks) {
  if (book < marks[0]) return "left by " + (marks[0] - book);
  if (book - marks[0] < 3) return "near first";
  if (book < marks[1]) return "middle";
  if (book === marks[1]) return "second marker";
  return "right by " + (book - marks[1]);
}`,
    calls: ["whichShelf(3, [5, 10])", "whichShelf(7, [5, 10])", "whichShelf(8, [5, 10])", "whichShelf(10, [5, 10])", "whichShelf(12, [5, 10])"],
    lesson: "Each test can rely on all the earlier ones having been false.",
  },
  {
    id: "closest-number",
    title: "Closest number",
    topic: "searching",
    level: 2,
    lang: "js",
    about: "Finds the number in a list that is nearest to a target, and how far away it is.",
    code: `function closest(list, target) {
  let best = list[0];
  for (let i = 1; i < list.length; i++) {
    if (Math.abs(list[i] - target) < Math.abs(best - target)) {
      best = list[i];
    }
  }
  return [best, Math.abs(best - target)];
}`,
    calls: ["closest([1, 5, 9], 6)", "closest([1, 5, 9], 8)", "closest([4, 8], 6)", "closest([7], 100)", "closest([10, -3, 2], 0)"],
    lesson: "On a tie, the comparison decides whether the earlier or the later value stays.",
  },
  {
    id: "binary-search-looks",
    title: "Search by halving",
    topic: "searching",
    level: 3,
    lang: "js",
    about: "Finds a value in a sorted list and counts how many places it looked at.",
    code: `function search(list, target) {
  let low = 0;
  let high = list.length - 1;
  let looks = 0;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    looks++;
    if (list[mid] === target) return [mid, looks];
    if (list[mid] < target) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return [-1, looks];
}`,
    calls: ["search([2, 5, 8, 12, 16, 23, 38], 12)", "search([2, 5, 8, 12, 16, 23, 38], 5)", "search([2, 5, 8, 12, 16, 23, 38], 38)", "search([2, 5, 8, 12, 16, 23, 38], 9)", "search([], 1)"],
    lesson: "The middle is left out of the next range, which is why the search always ends.",
  },
  {
    id: "pair-with-sum",
    title: "Two numbers that make a total",
    topic: "searching",
    level: 3,
    lang: "js",
    about: "Finds two numbers in a sorted list that add up to a target.",
    code: `function findPair(list, target) {
  let i = 0;
  let j = list.length - 1;
  while (i < j) {
    const sum = list[i] + list[j];
    if (sum === target) return [list[i], list[j]];
    if (sum < target) {
      i++;
    } else {
      j--;
    }
  }
  return null;
}`,
    calls: ["findPair([1, 2, 4, 7], 9)", "findPair([1, 2, 4, 7], 3)", "findPair([1, 2, 4, 7], 11)", "findPair([1, 2, 4, 7], 100)", "findPair([3, 3], 6)"],
    lesson: "Because the list is sorted, a sum that is too small can only be fixed from the low end.",
  },
];
