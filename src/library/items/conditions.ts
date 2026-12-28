import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "ticket-price",
    title: "Tickets for a group",
    topic: "conditions",
    level: 1,
    lang: "js",
    about: "Works out the cost of several tickets for visitors of one age.",
    code: `function ticketCost(age, count) {
  let price = 12;
  if (age < 13) price = 5;
  if (age < 5) price = 0;
  if (age >= 65) price = price - 4;
  let total = price * count;
  if (total >= 30) {
    total = total - 5;
  }
  return total;
}`,
    calls: ["ticketCost(3, 2)", "ticketCost(5, 1)", "ticketCost(13, 1)", "ticketCost(40, 3)", "ticketCost(65, 4)"],
    lesson: "Ages that sit exactly on a limit show the difference between < and <=.",
  },
  {
    id: "grade-letter",
    title: "Grade with bonus marks",
    topic: "conditions",
    level: 1,
    lang: "js",
    about: "Turns a test score and bonus marks, counted twice, into a grade.",
    code: `function grade(score, bonus) {
  const total = score + bonus * 2;
  if (total > 100) return "invalid";
  if (total >= 90) return "A";
  if (total >= 75) return "B";
  if (total >= 60) return "C";
  if (total >= 40) return "D";
  return "F, short by " + (40 - total);
}`,
    calls: ["grade(99, 3)", "grade(88, 1)", "grade(74, 1)", "grade(59, 0)", "grade(12, 5)"],
    lesson: "In a ladder of returns, the first true test wins and the rest are never reached.",
  },
  {
    id: "days-in-year",
    title: "Days in a year",
    topic: "conditions",
    level: 1,
    lang: "js",
    about: "Says how many days a given year has.",
    code: `function daysInYear(year) {
  if (year % 400 === 0) return 366;
  if (year % 100 === 0) return 365;
  if (year % 4 === 0) return 366;
  return 365;
}`,
    calls: ["daysInYear(2000)", "daysInYear(1900)", "daysInYear(2024)", "daysInYear(2023)", "daysInYear(2100)"],
    lesson: "When rules have exceptions, the most specific rule has to be tested first.",
  },
  {
    id: "parcel-cost",
    title: "Cost of a parcel",
    topic: "conditions",
    level: 1,
    lang: "js",
    about: "Prices a parcel by its weight and by whether it is sent express.",
    code: `function parcelCost(weight, express) {
  let cost = 4;
  if (weight > 10) {
    cost += 6;
  } else if (weight > 2) {
    cost += 3;
  }
  if (express) {
    cost = cost * 2;
  }
  return cost;
}`,
    calls: ["parcelCost(1, false)", "parcelCost(2, true)", "parcelCost(5, false)", "parcelCost(10, true)", "parcelCost(12, false)"],
    lesson: "An else if is skipped when the branch before it ran, while a separate if is always tested.",
  },
  {
    id: "fizz-buzz",
    title: "Fizz and Buzz",
    topic: "conditions",
    level: 2,
    lang: "js",
    about: "Plays the counting game where multiples of three and five are replaced by words.",
    code: `function fizzBuzz(n) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    if (i % 3 === 0 && i % 5 === 0) {
      out.push("FizzBuzz");
    } else if (i % 3 === 0) {
      out.push("Fizz");
    } else if (i % 5 === 0) {
      out.push("Buzz");
    } else {
      out.push(i);
    }
  }
  return out;
}`,
    calls: ["fizzBuzz(2)", "fizzBuzz(3)", "fizzBuzz(5)", "fizzBuzz(7)", "fizzBuzz(15)"],
    lesson: "The order of the branches matters when more than one test can be true.",
  },
  {
    id: "temperature-report",
    title: "Cold, mild and hot days",
    topic: "conditions",
    level: 2,
    lang: "js",
    about: "Counts how many temperatures in a list were cold, mild or hot.",
    code: `function report(temps) {
  const days = { cold: 0, mild: 0, hot: 0 };
  for (const t of temps) {
    if (t < 10) {
      days.cold++;
    } else if (t >= 25) {
      days.hot++;
    } else {
      days.mild++;
    }
  }
  return days;
}`,
    calls: ["report([])", "report([5])", "report([10, 24])", "report([25, 9, 18])", "report([30, 31, -2, 10])"],
    lesson: "Each value lands in exactly one branch, so check the values right at the limits.",
  },
];
