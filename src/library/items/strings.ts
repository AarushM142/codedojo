import type { LibraryItem } from "../types";

export const items: LibraryItem[] = [
  {
    id: "file-kind",
    title: "What a file name looks like",
    topic: "strings",
    level: 1,
    lang: "js",
    about: "Describes a file name by where its dot is and how long its ending is.",
    code: `function describeName(name) {
  const dot = name.lastIndexOf(".");
  if (dot === -1) return "no ending";
  if (dot === 0) return "hidden";
  const ending = name.length - dot - 1;
  if (ending > 3) return "long ending";
  if (dot >= 8) return "long name";
  return "short name";
}`,
    calls: ["describeName(\"README\")", "describeName(\".env\")", "describeName(\"page.jsonc\")", "describeName(\"holidays.jpg\")", "describeName(\"app.js\")"],
    lesson: "Positions start at zero, so the position of the dot equals the number of characters before it.",
  },
  {
    id: "dotted-backwards",
    title: "Spell it backwards",
    topic: "strings",
    level: 1,
    lang: "js",
    about: "Spells a word from its last letter to its first, with a dot after each letter.",
    code: `function backwards(word) {
  let out = "";
  for (let i = word.length - 1; i >= 0; i--) {
    out = out + word[i] + ".";
  }
  return out;
}`,
    calls: ["backwards(\"cat\")", "backwards(\"\")", "backwards(\"a\")", "backwards(\"Dojo\")", "backwards(\"no\")"],
    lesson: "When counting down, the first and last positions are the ones to check.",
  },
  {
    id: "vowel-count",
    title: "Score a text",
    topic: "strings",
    level: 2,
    lang: "js",
    about: "Counts vowels and all other characters except spaces, and scores a vowel as two points.",
    code: `function scoreLetters(text) {
  const counts = { vowels: 0, others: 0 };
  for (const ch of text.toLowerCase()) {
    if ("aeiou".includes(ch)) {
      counts.vowels++;
    } else if (ch !== " ") {
      counts.others++;
    }
  }
  counts.score = counts.vowels * 2 + counts.others;
  return counts;
}`,
    calls: ["scoreLetters(\"Code\")", "scoreLetters(\"\")", "scoreLetters(\"sky\")", "scoreLetters(\"a e i\")", "scoreLetters(\"Hi Ann\")"],
    lesson: "Changing the case first means one test covers both capital and small letters.",
  },
  {
    id: "long-word-initials",
    title: "Initials of the longer words",
    topic: "strings",
    level: 2,
    lang: "js",
    about: "Builds an abbreviation of up to three letters and notes how many short words were skipped.",
    code: `function initials(text) {
  let out = "";
  let skipped = 0;
  for (const word of text.split(" ")) {
    if (word.length > 2) {
      out += word[0].toUpperCase();
    } else {
      skipped++;
    }
    if (out.length >= 3) {
      break;
    }
  }
  return out + skipped;
}`,
    calls: ["initials(\"national aeronautics and space\")", "initials(\"bank of india\")", "initials(\"a to z\")", "initials(\"the big bang\")", "initials(\"java virtual machine\")"],
    lesson: "A break ends the loop, so later words are never looked at.",
  },
  {
    id: "run-length-code",
    title: "Shorten repeated letters",
    topic: "strings",
    level: 2,
    lang: "js",
    about: "Writes each run of equal letters as the letter followed by how many there were.",
    code: `function encode(text) {
  let out = "";
  let count = 1;
  for (let i = 1; i <= text.length; i++) {
    if (text[i] === text[i - 1]) {
      count++;
    } else {
      out += text[i - 1] + count;
      count = 1;
    }
  }
  return out;
}`,
    calls: ["encode(\"\")", "encode(\"a\")", "encode(\"aaab\")", "encode(\"abab\")", "encode(\"xxyyyx\")"],
    lesson: "The loop goes one step past the end so that the last run is written too.",
  },
  {
    id: "mirror-fixes",
    title: "Letters that break the mirror",
    topic: "strings",
    level: 3,
    lang: "js",
    about: "Counts how many letters must change for a word to read the same both ways.",
    code: `function mirrorFixes(word) {
  let left = 0;
  let right = word.length - 1;
  let fixes = 0;
  while (left < right) {
    if (word[left] !== word[right]) {
      fixes++;
    }
    left++;
    right--;
  }
  return fixes;
}`,
    calls: ["mirrorFixes(\"level\")", "mirrorFixes(\"abca\")", "mirrorFixes(\"abcd\")", "mirrorFixes(\"x\")", "mirrorFixes(\"racing\")"],
    lesson: "Two positions that walk towards each other check each pair once.",
  },
];
