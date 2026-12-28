import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "bubble-sort-swaps",
    title: "Bubble sort with a swap count",
    topic: "sorting",
    level: 3,
    lang: "js",
    about: "Sorts a copy of a list and counts the swaps it needed.",
    code: `function bubbleSort(list) {
  const a = list.slice();
  let swaps = 0;
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < a.length - 1 - i; j++) {
      if (a[j] > a[j + 1]) {
        const t = a[j];
        a[j] = a[j + 1];
        a[j + 1] = t;
        swaps++;
      }
    }
  }
  return [a, swaps];
}`,
    calls: ["bubbleSort([3, 1, 2])", "bubbleSort([1, 2, 3])", "bubbleSort([4, 3, 2, 1])", "bubbleSort([5, 5, 1])", "bubbleSort([])"],
    lesson: "Each pass of the outer loop settles one more value at the end.",
  },
  {
    id: "selection-sort-down",
    title: "Largest first",
    topic: "sorting",
    level: 3,
    lang: "js",
    about: "Sorts a copy of a list from largest to smallest.",
    code: `function sortDown(list) {
  const a = list.slice();
  for (let i = 0; i < a.length; i++) {
    let top = i;
    for (let j = i + 1; j < a.length; j++) {
      if (a[j] > a[top]) {
        top = j;
      }
    }
    const t = a[i];
    a[i] = a[top];
    a[top] = t;
  }
  return a;
}`,
    calls: ["sortDown([1, 3, 2])", "sortDown([9, 8])", "sortDown([2, 7, 2, 5])", "sortDown([4])", "sortDown([-1, 0, -5])"],
    lesson: "The inner loop only remembers a position, and the swap happens once per pass.",
  },
  {
    id: "insertion-sort-shifts",
    title: "Insert into place",
    topic: "sorting",
    level: 3,
    lang: "js",
    about: "Sorts a copy of a list by sliding each value back into place, counting the slides.",
    code: `function insertionSort(list) {
  const a = list.slice();
  let shifts = 0;
  for (let i = 1; i < a.length; i++) {
    const current = a[i];
    let j = i - 1;
    while (j >= 0 && a[j] > current) {
      a[j + 1] = a[j];
      j--;
      shifts++;
    }
    a[j + 1] = current;
  }
  return [a, shifts];
}`,
    calls: ["insertionSort([2, 1])", "insertionSort([1, 2, 3, 4])", "insertionSort([3, 1, 2])", "insertionSort([5, 4, 3])", "insertionSort([7])"],
    lesson: "A list that is already in order costs no slides at all.",
  },
  {
    id: "short-words-first",
    title: "Short words first",
    topic: "sorting",
    level: 3,
    lang: "js",
    about: "Orders words by length, and alphabetically when the lengths match.",
    code: `function arrange(words) {
  const a = words.slice();
  for (let i = 0; i < a.length; i++) {
    for (let j = i + 1; j < a.length; j++) {
      const shorter = a[j].length < a[i].length;
      const earlier = a[j].length === a[i].length && a[j] < a[i];
      if (shorter || earlier) {
        const t = a[i];
        a[i] = a[j];
        a[j] = t;
      }
    }
  }
  return a;
}`,
    calls: ["arrange([\"ccc\", \"a\", \"bb\"])", "arrange([\"pear\", \"fig\", \"apple\"])", "arrange([\"b\", \"a\"])", "arrange([\"no\", \"an\", \"a\"])", "arrange([])"],
    lesson: "The second rule only matters when the first one cannot separate two values.",
  },
];
