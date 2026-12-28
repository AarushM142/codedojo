import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "first-few-total",
    title: "Total of the first few",
    topic: "arrays",
    level: 1,
    lang: "js",
    about: "Adds up at most the first n numbers of a list.",
    code: `function firstTotal(list, n) {
  let sum = 0;
  for (let i = 0; i < n && i < list.length; i++) {
    sum += list[i];
  }
  return sum;
}`,
    calls: ["firstTotal([4, 5, 6], 2)", "firstTotal([4, 5, 6], 0)", "firstTotal([4, 5, 6], 5)", "firstTotal([], 3)", "firstTotal([10, -2, 7, 1], 3)"],
    lesson: "With two limits joined by &&, the loop stops at whichever is reached first.",
  },
  {
    id: "plus-minus-total",
    title: "Plus, then minus",
    topic: "arrays",
    level: 1,
    lang: "js",
    about: "Adds and subtracts the numbers of a list in turn, each raised by one, and doubles the outcome.",
    code: `function zigzag(list) {
  let sign = 1;
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    total = total + sign * (list[i] + 1);
    sign = -sign;
  }
  return total * 2;
}`,
    calls: ["zigzag([])", "zigzag([9])", "zigzag([9, 4])", "zigzag([1, 2, 3])", "zigzag([10, 20, 30, 40])"],
    lesson: "A variable that flips on every turn treats odd and even positions differently.",
  },
  {
    id: "top-two-scores",
    title: "The two best scores",
    topic: "arrays",
    level: 2,
    lang: "js",
    about: "Finds the two highest valid scores, the gap between them and how many were 5 or more.",
    code: `function topTwo(scores) {
  let best = 0;
  let second = 0;
  let high = 0;
  for (const s of scores) {
    if (s > 100) continue;
    if (s >= 5) high++;
    if (s > best) {
      second = best;
      best = s;
    } else if (s > second) {
      second = s;
    }
  }
  return [best, second, best - second, high];
}`,
    calls: ["topTwo([3, 9, 5])", "topTwo([9, 3])", "topTwo([7, 7, 2])", "topTwo([4])", "topTwo([101, 1, 2, 3, 4])"],
    lesson: "When a new best arrives, the old best has to be saved before it is replaced.",
  },
  {
    id: "squash-repeats",
    title: "Squash repeated neighbours",
    topic: "arrays",
    level: 2,
    lang: "js",
    about: "Removes values that repeat the one right before them.",
    code: `function squash(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] !== out[out.length - 1]) {
      out.push(list[i]);
    }
  }
  return out;
}`,
    calls: ["squash([1, 1, 2])", "squash([1, 2, 1])", "squash([])", "squash([5, 5, 5, 5])", "squash([3, 3, 4, 4, 3])"],
    lesson: "Comparing with the last kept value is not the same as searching the whole result.",
  },
  {
    id: "merge-sorted-lists",
    title: "Merge two sorted lists",
    topic: "arrays",
    level: 3,
    lang: "js",
    about: "Joins two lists that are already sorted into one sorted list.",
    code: `function merge(a, b) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] <= b[j]) {
      out.push(a[i]);
      i++;
    } else {
      out.push(b[j]);
      j++;
    }
  }
  return out.concat(a.slice(i), b.slice(j));
}`,
    calls: ["merge([1, 3], [2, 4])", "merge([5, 6], [1])", "merge([], [2, 2])", "merge([1, 2, 9], [2, 3])", "merge([4], [4, 8])"],
    lesson: "Only the position that gave a value moves forward, and the leftovers are added at the end.",
  },
  {
    id: "longest-within-budget",
    title: "Longest stretch within a budget",
    topic: "arrays",
    level: 3,
    lang: "js",
    about: "Finds how many neighbouring prices can be bought in a row without passing a limit.",
    code: `function longestRun(prices, limit) {
  let start = 0;
  let sum = 0;
  let best = 0;
  for (let end = 0; end < prices.length; end++) {
    sum += prices[end];
    while (sum > limit) {
      sum -= prices[start];
      start++;
    }
    best = Math.max(best, end - start + 1);
  }
  return best;
}`,
    calls: ["longestRun([2, 1, 3], 6)", "longestRun([2, 1, 3], 3)", "longestRun([5, 1, 1, 1], 3)", "longestRun([4, 4], 3)", "longestRun([1, 2, 3, 4, 5], 9)"],
    lesson: "A window grows at one end and shrinks at the other only while it is too big.",
  },
];
