import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "order-with-shipping",
    title: "Order total with shipping",
    topic: "objects",
    level: 1,
    lang: "js",
    about: "Adds the right shipping fee to an order.",
    code: `function amountDue(order) {
  let fee = 8;
  if (order.country !== "IN") {
    fee = 20;
  }
  if (order.total >= 50) {
    fee = fee - 5;
  }
  if (order.member) {
    fee = fee / 2;
  }
  return order.total + fee;
}`,
    calls: ["amountDue({ total: 20, member: false, country: \"IN\" })", "amountDue({ total: 50, member: false, country: \"IN\" })", "amountDue({ total: 20, member: true, country: \"IN\" })", "amountDue({ total: 30, member: false, country: \"US\" })", "amountDue({ total: 60, member: true, country: \"US\" })"],
    lesson: "Changes to a fee happen in order, so halving after a discount is not the same as before it.",
  },
  {
    id: "vote-winner",
    title: "Count the votes",
    topic: "objects",
    level: 2,
    lang: "js",
    about: "Finds the name that first reached the highest number of votes, and that number.",
    code: `function winner(votes) {
  const counts = {};
  let top = "nobody";
  let most = 0;
  for (const name of votes) {
    if (name === "") continue;
    counts[name] = (counts[name] || 0) + 1;
    if (counts[name] > most) {
      most = counts[name];
      top = name;
    }
  }
  return top + ":" + most;
}`,
    calls: ["winner([\"a\", \"b\", \"a\"])", "winner([\"b\", \"\", \"a\"])", "winner([])", "winner([\"x\", \"y\", \"y\", \"x\"])", "winner([\"c\", \"d\", \"d\", \"d\", \"c\"])"],
    lesson: "Whether a tie replaces the leader depends on the comparison that is used.",
  },
  {
    id: "shop-stock",
    title: "Stock and takings",
    topic: "objects",
    level: 2,
    lang: "js",
    about: "Sells items from a shop's stock, adds up the takings and lists the orders that could not be filled.",
    code: `function sell(stock, orders) {
  const left = { ...stock };
  const missed = [];
  let earned = 0;
  for (const item of orders) {
    if (left[item] > 0) {
      left[item] -= 1;
      earned = earned + 5;
      if (left[item] === 0) earned = earned + 1;
    } else {
      missed.push(item);
    }
  }
  return { left, earned, missed };
}`,
    calls: ["sell({ pen: 2 }, [\"pen\"])", "sell({ pen: 1 }, [\"pen\", \"pen\"])", "sell({ pen: 1 }, [\"ink\"])", "sell({ cup: 0 }, [\"cup\"])", "sell({ a: 2, b: 1 }, [\"b\", \"a\", \"b\"])"],
    lesson: "A missing name and a count of zero both fail the same test, for different reasons.",
  },
  {
    id: "words-by-length",
    title: "Group words by length",
    topic: "objects",
    level: 2,
    lang: "js",
    about: "Puts short words into groups that share a length and counts the ones left out.",
    code: `function group(words) {
  const groups = {};
  let skipped = 0;
  for (const word of words) {
    if (word.length === 0 || word.length > 4) {
      skipped++;
      continue;
    }
    if (!groups[word.length]) {
      groups[word.length] = [];
    }
    groups[word.length].push(word);
  }
  groups.skipped = skipped;
  return groups;
}`,
    calls: ["group([\"hi\", \"cat\", \"ox\"])", "group([])", "group([\"a\", \"four\"])", "group([\"\", \"to\"])", "group([\"one\", \"two\", \"three\"])"],
    lesson: "A group has to exist before something can be added to it.",
  },
  {
    id: "class-marks",
    title: "Summary of class marks",
    topic: "objects",
    level: 2,
    lang: "js",
    about: "Lists who passed and works out the average mark.",
    code: `function summary(marks) {
  const names = Object.keys(marks);
  const passed = [];
  let total = 0;
  for (const name of names) {
    total += marks[name];
    if (marks[name] >= 40) {
      passed.push(name);
    }
  }
  const average = names.length > 0 ? total / names.length : 0;
  return { passed, average };
}`,
    calls: ["summary({})", "summary({ ana: 40 })", "summary({ bo: 39, cy: 41 })", "summary({ di: 90, ed: 10, fi: 50 })", "summary({ gu: 0, hal: 100 })"],
    lesson: "Every mark counts towards the total, but only some names go on the list.",
  },
];
