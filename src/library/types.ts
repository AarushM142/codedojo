export const TOPICS = ["loops", "conditions", "arrays", "strings", "objects", "recursion", "searching", "sorting", "numbers"] as const;
export interface LibraryItem {
  /** kebab-case. Never changes once released, because finished items are remembered by it. */
  id: string;
  title: string;
  topic: (typeof TOPICS)[number];
  level: 1 | 2 | 3;
  lang: "js" | "python";
  /** One sentence: what the function is for. */
  about: string;
  code: string;
  /** 2 to 5. */
  calls: string[];
  /** Shown only after a round. */
  lesson: string;
}
