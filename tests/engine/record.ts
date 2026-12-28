// Records the questions the engine asked before it was split (AC-0.2). This branch no longer has that engine, so the
// script runs only from a checkout of commit 63247f7, where src/runner/anycode.ts exists:
//   git worktree add <dir> 63247f7 && copy this file to <dir>/tests/engine/record.ts && cd <dir> && npx tsx tests/engine/record.ts <out.json> [--free]
// --free replaces the clock with one that never runs out, so the output shows what counted steps alone would ask.
// Run it twice with the real clock and compare the two files. Only then is the output the reference.
import { writeFileSync } from "node:fs";
import { samples } from "../../src/samples";

if (process.argv.includes("--free")) Object.defineProperty(performance, "now", { value: () => 0, configurable: true });
// The path is a variable so that TypeScript does not look for a file this branch has deleted.
type Q = { id: string; [key: string]: unknown };
interface OldEngine { anyRound(code: string, calls: string[], asked: string[]): Q[]; anyRebuild(code: string, calls: string[], ids: string[]): (Q | null)[] }
const enginePath = "../../src/runner/anycode";
const { anyRebuild, anyRound } = (await import(enginePath)) as OldEngine;

const lab: { name: string; code: string; calls: string[] }[] = [
  { name: "isPalindrome", code: `function isPalindrome(text) {
  const clean = text.toLowerCase();
  let left = 0;
  let right = clean.length - 1;
  while (left < right) {
    if (clean[left] !== clean[right]) return false;
    left++;
    right--;
  }
  return true;
}`, calls: ['isPalindrome("Level")', 'isPalindrome("abca")', 'isPalindrome("ab")', 'isPalindrome("noon")'] },
  { name: "binarySearch", code: samples[0].code, calls: samples[0].calls },
  { name: "bubbleSort", code: samples[1].code, calls: samples[1].calls },
  { name: "grade", code: samples[2].code, calls: samples[2].calls },
  { name: "wordCount", code: `export function wordCount(text: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const word of text.toLowerCase().split(" ")) {
    if (word === "") continue;
    counts[word] = (counts[word] || 0) + 1;
  }
  return counts;
}`, calls: ['wordCount("the cat and the hat")', 'wordCount("a  a")', 'wordCount("")'] },
  { name: "binarySearchVariant", code: `function binarySearch(list, target) {
  let start = 0, end = list.length;
  while (start < end) {
    const middle = (start + end) >> 1;
    if (list[middle] < target) start = middle + 1;
    else end = middle;
  }
  return list[start] === target ? start : -1;
}`, calls: samples[0].calls },
  { name: "factorial", code: `function factorial(n) {
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}`, calls: ["factorial(5)", "factorial(0)", "factorial(10)"] },
  { name: "gcd", code: `function gcd(a, b) {
  while (b !== 0) {
    const t = b;
    b = a % b;
    a = t;
  }
  return a;
}`, calls: ["gcd(12, 18)", "gcd(7, 5)", "gcd(9, 0)"] },
  { name: "fib", code: `function fib(n) {
  if (n < 2) return n;
  let a = 0, b = 1;
  for (let i = 2; i <= n; i++) {
    const next = a + b;
    a = b;
    b = next;
  }
  return b;
}`, calls: ["fib(10)", "fib(20)", "fib(1)"] },
  { name: "primesUpTo", code: `function primesUpTo(limit) {
  const isPrime = [];
  const primes = [];
  for (let i = 2; i <= limit; i++) isPrime[i] = true;
  for (let i = 2; i <= limit; i++) {
    if (isPrime[i]) {
      primes.push(i);
      for (let j = i * i; j <= limit; j += i) isPrime[j] = false;
    }
  }
  return primes;
}`, calls: ["primesUpTo(10)", "primesUpTo(30)", "primesUpTo(2)"] },
  { name: "fizzbuzz", code: `function fizzbuzz(n) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    if (i % 15 === 0) out.push("FizzBuzz");
    else if (i % 3 === 0) out.push("Fizz");
    else if (i % 5 === 0) out.push("Buzz");
    else out.push(String(i));
  }
  return out.join(" ");
}`, calls: ["fizzbuzz(5)", "fizzbuzz(15)", "fizzbuzz(0)"] },
  { name: "sumDigits", code: `function sumDigits(n) {
  let total = 0;
  while (n > 0) {
    total += n % 10;
    n = Math.floor(n / 10);
  }
  return total;
}`, calls: ["sumDigits(1234)", "sumDigits(9)", "sumDigits(0)"] },
  { name: "reverseWords", code: `function reverseWords(text) {
  const words = text.split(" ");
  const out = [];
  for (let i = words.length - 1; i >= 0; i--) out.push(words[i]);
  return out.join(" ");
}`, calls: ['reverseWords("one two three")', 'reverseWords("hello")', 'reverseWords("")'] },
  { name: "countVowels", code: `function countVowels(text) {
  let count = 0;
  for (const ch of text.toLowerCase()) {
    if ("aeiou".includes(ch)) count++;
  }
  return count;
}`, calls: ['countVowels("Education")', 'countVowels("rhythm")', 'countVowels("AEIOU")'] },
  { name: "maxOf", code: `function maxOf(list) {
  let best = list[0];
  for (const x of list) {
    if (x > best) best = x;
  }
  return best;
}`, calls: ["maxOf([3, 9, 2])", "maxOf([-5, -1])", "maxOf([7])"] },
  { name: "flatten", code: `function flatten(list) {
  const out = [];
  for (const item of list) {
    if (Array.isArray(item)) out.push(...flatten(item));
    else out.push(item);
  }
  return out;
}`, calls: ["flatten([1, [2, [3]]])", "flatten([[], 4])", "flatten([5])"] },
  { name: "titleCase", code: `function titleCase(text) {
  return text
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}`, calls: ['titleCase("hello big world")', 'titleCase("a")', 'titleCase("")'] },
  { name: "average", code: `function average(list) {
  if (list.length === 0) return 0;
  let sum = 0;
  for (const x of list) sum += x;
  return sum / list.length;
}`, calls: ["average([1, 2, 3, 4])", "average([])", "average([10])"] },
  { name: "countBy", code: `function countBy(list, key) {
  const counts = {};
  for (const item of list) {
    const k = item[key];
    counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}`, calls: ['countBy([{ a: "x" }, { a: "y" }, { a: "x" }], "a")', 'countBy([], "a")', 'countBy([{ b: 1 }], "b")'] },
  { name: "isAnagram", code: `function isAnagram(a, b) {
  const sortLetters = (s) => s.replace(/\\s/g, "").toLowerCase().split("").sort().join("");
  return sortLetters(a) === sortLetters(b);
}`, calls: ['isAnagram("listen", "silent")', 'isAnagram("abc", "abd")', 'isAnagram("a b", "ba")'] },
  { name: "chunk", code: `function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}`, calls: ["chunk([1, 2, 3, 4, 5], 2)", "chunk([], 3)", "chunk([1], 4)"] },
  { name: "toRoman", code: `function toRoman(n) {
  const table = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [value, sym] of table) {
    while (n >= value) {
      out += sym;
      n -= value;
    }
  }
  return out;
}`, calls: ["toRoman(3)", "toRoman(9)", "toRoman(14)"] },
  { name: "twoSum", code: `function twoSum(list, target) {
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[i] + list[j] === target) return [i, j];
    }
  }
  return null;
}`, calls: ["twoSum([2, 7, 11, 15], 9)", "twoSum([1, 2], 10)", "twoSum([3, 3], 6)"] },
  { name: "clamp", code: `export function clamp(value: number, low: number, high: number): number {
  if (value < low) return low;
  if (value > high) return high;
  return value;
}`, calls: ["clamp(5, 0, 10)", "clamp(-3, 0, 10)", "clamp(42, 0, 10)"] },
  { name: "caesar", code: `function caesar(text: string, shift: number): string {
  return text.replace(/[a-z]/gi, (ch) => {
    const base = ch <= "Z" ? 65 : 97;
    return String.fromCharCode((((ch.charCodeAt(0) - base + shift) % 26) + 26) % 26 + base);
  });
}`, calls: ['caesar("abc", 1)', 'caesar("Zz", 2)', 'caesar("hi", -1)'] },
  { name: "slowSum", code: `function slowSum(n) {
  let s = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) s += 1;
  return s;
}`, calls: ["slowSum(300)", "slowSum(20)"] },
];

interface Entry { name: string; code: string; calls: string[]; rounds: unknown[] }
const out: Entry[] = [];
for (const fn of lab) {
  const asked: string[] = [];
  const rounds: unknown[] = [];
  for (let n = 0; n < 3; n++) {
    try {
      const qs = anyRound(fn.code, fn.calls, asked);
      const rebuilt = anyRebuild(fn.code, fn.calls, qs.map((q) => q.id));
      rounds.push({ questions: qs, rebuilt });
      asked.push(...qs.map((q) => q.id));
    } catch (err) {
      rounds.push({ error: (err as Error).message });
      break;
    }
  }
  out.push({ name: fn.name, code: fn.code, calls: fn.calls, rounds });
}

const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
if (!file) throw new Error("Give the output file.");
writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
console.log(`${out.length} functions, ${out.reduce((n, f) => n + f.rounds.length, 0)} rounds, written to ${file}`);
