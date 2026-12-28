import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "other-orders",
    title: "Other ways to order books",
    topic: "numbers",
    level: 1,
    lang: "js",
    about: "Counts the ways to line up n books other than the way they stand now.",
    code: `function otherOrders(n) {
  let ways = 1;
  for (let i = 2; i <= n; i++) {
    ways = ways * i;
  }
  return ways - 1;
}`,
    calls: ["otherOrders(0)", "otherOrders(1)", "otherOrders(3)", "otherOrders(5)", "otherOrders(7)"],
    lesson: "For very small inputs the loop may not run at all, and the starting value is used.",
  },
  {
    id: "clock-words",
    title: "Hour in words",
    topic: "numbers",
    level: 1,
    lang: "js",
    about: "Turns an hour from 0 to 23 into everyday clock text.",
    code: `function clock(hour) {
  if (hour === 0) return "midnight";
  if (hour < 12) return hour + " am";
  if (hour === 12) return "noon";
  return hour - 12 + " pm";
}`,
    calls: ["clock(0)", "clock(5)", "clock(12)", "clock(13)", "clock(23)"],
    lesson: "Special values need their own test before the general rule takes them.",
  },
  {
    id: "even-odd-digits",
    title: "Even and odd digits",
    topic: "numbers",
    level: 2,
    lang: "js",
    about: "Counts the even and odd digits of a whole number above zero.",
    code: `function digitKinds(n) {
  const counts = { even: 0, odd: 0 };
  while (n > 0) {
    const digit = n % 10;
    if (digit % 2 === 0) {
      counts.even++;
    } else {
      counts.odd++;
    }
    n = Math.floor(n / 10);
  }
  return counts;
}`,
    calls: ["digitKinds(0)", "digitKinds(7)", "digitKinds(248)", "digitKinds(1305)", "digitKinds(12)"],
    lesson: "Remainder by ten reads the last digit, and dividing by ten and rounding down removes it.",
  },
  {
    id: "halve-or-triple",
    title: "Halve or triple",
    topic: "numbers",
    level: 2,
    lang: "js",
    about: "Follows a number until it reaches one, halving even values, and tripling odd ones and adding one.",
    code: `function journey(n) {
  const path = [n];
  while (n > 1) {
    if (n % 2 === 0) {
      n = n / 2;
    } else {
      n = 3 * n + 1;
    }
    path.push(n);
  }
  return path;
}`,
    calls: ["journey(1)", "journey(2)", "journey(3)", "journey(8)", "journey(5)"],
    lesson: "The list starts with the first number before the loop has done anything.",
  },
  {
    id: "primes-up-to",
    title: "Primes up to a limit",
    topic: "numbers",
    level: 3,
    lang: "js",
    about: "Lists all prime numbers that are not larger than a limit.",
    code: `function primes(limit) {
  const found = [];
  for (let n = 2; n <= limit; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) {
      if (n % d === 0) {
        prime = false;
        break;
      }
    }
    if (prime) found.push(n);
  }
  return found;
}`,
    calls: ["primes(1)", "primes(2)", "primes(4)", "primes(10)", "primes(25)"],
    lesson: "Squares of primes are the values that test where the inner loop stops.",
  },
  {
    id: "common-divisor-steps",
    title: "Common divisor by subtracting",
    topic: "numbers",
    level: 3,
    lang: "js",
    about: "Finds the greatest common divisor of two positive numbers and counts the subtractions.",
    code: `function divisor(a, b, steps = 0) {
  if (a === b) return [a, steps];
  if (a > b) {
    return divisor(a - b, b, steps + 1);
  }
  return divisor(a, b - a, steps + 1);
}`,
    calls: ["divisor(6, 6)", "divisor(9, 6)", "divisor(4, 10)", "divisor(7, 1)", "divisor(15, 25)"],
    lesson: "Whichever number is larger at that moment is the one that shrinks, so one of them can shrink many times in a row.",
  },
];
