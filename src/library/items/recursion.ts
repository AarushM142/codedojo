import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "fast-power",
    title: "Power by halving",
    topic: "recursion",
    level: 3,
    lang: "js",
    about: "Raises a number to a whole power by solving half of it first.",
    code: `function power(base, exp) {
  if (exp === 0) return 1;
  const half = power(base, Math.floor(exp / 2));
  if (exp % 2 === 0) {
    return half * half;
  }
  return half * half * base;
}`,
    calls: ["power(2, 0)", "power(2, 3)", "power(3, 4)", "power(5, 1)", "power(2, 10)"],
    lesson: "The stopping case gives the first value, and every level above builds on it.",
  },
  {
    id: "weighted-nested-sum",
    title: "Sum of nested lists",
    topic: "recursion",
    level: 3,
    lang: "js",
    about: "Adds up numbers in lists inside lists, counting deeper numbers more.",
    code: `function deepSum(list, depth) {
  let total = 0;
  for (const item of list) {
    if (Array.isArray(item)) {
      total += deepSum(item, depth + 1);
    } else {
      total += item * depth;
    }
  }
  return total;
}`,
    calls: ["deepSum([1, 2], 1)", "deepSum([1, [2]], 1)", "deepSum([], 1)", "deepSum([[3, [4]]], 1)", "deepSum([5, [1, 1], 2], 1)"],
    lesson: "Each call has its own depth, and going back up does not change the caller's.",
  },
  {
    id: "stair-ways",
    title: "Ways to climb stairs",
    topic: "recursion",
    level: 3,
    lang: "js",
    about: "Counts the ways to climb stairs taking one or two steps at a time.",
    code: `function ways(steps) {
  if (steps < 0) return 0;
  if (steps === 0) return 1;
  return ways(steps - 1) + ways(steps - 2);
}`,
    calls: ["ways(0)", "ways(1)", "ways(2)", "ways(4)", "ways(7)"],
    lesson: "With two recursive calls, both stopping cases shape the final count.",
  },
  {
    id: "tower-moves",
    title: "Moving a tower of discs",
    topic: "recursion",
    level: 3,
    lang: "js",
    about: "Lists the moves that shift a stack of discs from one peg to another.",
    code: `function hanoi(n, from, to, via, moves = []) {
  if (n > 0) {
    hanoi(n - 1, from, via, to, moves);
    moves.push(from + to);
    hanoi(n - 1, via, to, from, moves);
  }
  return moves;
}`,
    calls: ["hanoi(0, \"A\", \"C\", \"B\")", "hanoi(1, \"A\", \"C\", \"B\")", "hanoi(2, \"A\", \"C\", \"B\")", "hanoi(3, \"A\", \"C\", \"B\")", "hanoi(2, \"X\", \"Y\", \"Z\")"],
    lesson: "The roles of the pegs swap at each level, so follow which argument goes where.",
  },
  {
    id: "digit-root",
    title: "One digit from many",
    topic: "recursion",
    level: 3,
    lang: "js",
    about: "Keeps adding the digits of a number until one digit is left, and counts the rounds.",
    code: `function digitRoot(n, rounds = 0) {
  if (n < 10) return [n, rounds];
  let sum = 0;
  let rest = n;
  while (rest > 0) {
    sum = sum + (rest % 10);
    rest = Math.floor(rest / 10);
  }
  return digitRoot(sum, rounds + 1);
}`,
    calls: ["digitRoot(7)", "digitRoot(10)", "digitRoot(99)", "digitRoot(4567)", "digitRoot(38)"],
    lesson: "Each call works on a smaller number than the one before, until a single digit is left.",
  },
];
