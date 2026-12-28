import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "packed-order-total",
    title: "Total for a packed order",
    topic: "loops",
    level: 1,
    lang: "js",
    about: "Adds up the prices in an order, with a charge for wrapping each item and one for the box.",
    code: `function orderTotal(prices) {
  let sum = 0;
  for (let i = 0; i < prices.length; i++) {
    sum = sum + prices[i] + 2;
  }
  return sum + 5;
}`,
    calls: ["orderTotal([])", "orderTotal([5])", "orderTotal([3, 4])", "orderTotal([1, 2, 3])", "orderTotal([10, 20, 30, 40])"],
    lesson: "Check what is added inside the loop, once per item, and what is added only once after it.",
  },
  {
    id: "lily-pad-days",
    title: "Hours to cover the pond",
    topic: "loops",
    level: 1,
    lang: "js",
    about: "Counts the hours a lily pad that doubles daily needs to cover a pond, leaving one unit free for the frog.",
    code: `function hoursToCover(size, pond) {
  const goal = pond - 1;
  let days = 0;
  let covered = size;
  while (covered < goal) {
    covered = covered + covered;
    days++;
  }
  return days * 24;
}`,
    calls: ["hoursToCover(1, 8)", "hoursToCover(5, 5)", "hoursToCover(1, 100)", "hoursToCover(10, 15)", "hoursToCover(3, 24)"],
    lesson: "A while loop checks its condition before every turn, including the first one.",
  },
  {
    id: "every-second-total",
    title: "Every second number",
    topic: "loops",
    level: 1,
    lang: "js",
    about: "Adds up the first, third, fifth and every other following number in a list.",
    code: `function everySecond(list) {
  let sum = 0;
  for (let i = 0; i < list.length; i += 2) {
    sum += list[i];
  }
  return sum;
}`,
    calls: ["everySecond([])", "everySecond([7])", "everySecond([1, 2])", "everySecond([4, 9, 6])", "everySecond([2, 8, 3, 8, 5])"],
    lesson: "The step of a loop decides which positions are ever looked at.",
  },
  {
    id: "rope-pieces",
    title: "Cutting a rope",
    topic: "loops",
    level: 1,
    lang: "js",
    about: "Says how many pieces of one length can be cut from a rope and how much is left over.",
    code: `function cutRope(length, piece) {
  let count = 0;
  while (length >= piece) {
    length = length - piece;
    count++;
  }
  return count + " pieces, " + length + " left";
}`,
    calls: ["cutRope(10, 3)", "cutRope(12, 4)", "cutRope(2, 5)", "cutRope(25, 7)", "cutRope(9, 1)"],
    lesson: "Test a loop with an exact fit: that is where the edge of its condition shows.",
  },
  {
    id: "times-table",
    title: "Times table with a ceiling",
    topic: "loops",
    level: 2,
    lang: "js",
    about: "Lists the first multiples of a number without going past a highest value.",
    code: `function table(n, count, highest) {
  const list = [];
  for (let i = 1; i <= count; i++) {
    if (n * i > highest) {
      break;
    }
    list.push(n * i);
  }
  return list;
}`,
    calls: ["table(3, 4, 100)", "table(5, 5, 12)", "table(7, 3, 7)", "table(10, 2, 5)", "table(2, 6, 8)"],
    lesson: "A loop can end in two ways: its own condition, or a break inside it.",
  },
  {
    id: "account-fees",
    title: "Balance with overdraft fees",
    topic: "loops",
    level: 2,
    lang: "js",
    about: "Applies payments to a balance, charges a fee each time it is below zero and adds a penalty for repeats.",
    code: `function settle(start, changes) {
  let balance = start;
  let fees = 0;
  for (const change of changes) {
    balance += change;
    if (balance < 0) {
      balance -= 5;
      fees++;
    }
  }
  if (fees >= 2) {
    balance = balance - 10;
  }
  return [balance, fees];
}`,
    calls: ["settle(10, [5, -3])", "settle(10, [-20])", "settle(0, [-1, 10])", "settle(5, [-5])", "settle(20, [-30, -1, 50])"],
    lesson: "A value that changes inside a loop carries into the next turn, so one early change affects all later ones.",
  },
];
