import { TOPICS, type LibraryItem } from "./types";

export interface Filters { topic: string; level: string; lang: string; q: string }

/** The address can hold anything, so a value that is not one of the choices counts as no filter. */
export function filtersOf(query: URLSearchParams): Filters {
  const one = (name: string, allowed: readonly string[]) => { const v = query.get(name) ?? ""; return allowed.includes(v) ? v : ""; };
  return { topic: one("topic", TOPICS), level: one("level", ["1", "2", "3"]), lang: one("lang", ["js", "python"]), q: query.get("q") ?? "" };
}

/** `?topic=loops&level=1`, or nothing when no filter is set. */
export function queryOf(f: Filters): string {
  const text = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  return text ? `?${text}` : "";
}

/** The items that pass the filters, easiest first. */
export function find(items: LibraryItem[], f: Filters): LibraryItem[] {
  const q = f.q.trim().toLowerCase();
  return items
    .filter((i) => (!f.topic || i.topic === f.topic) && (!f.level || String(i.level) === f.level) && (!f.lang || i.lang === f.lang) && i.title.toLowerCase().includes(q))
    .sort((a, b) => a.level - b.level);
}

/** Where a new visitor should begin. */
export const startHere = (shown: LibraryItem[], finishedAny: boolean) => (finishedAny ? undefined : shown.find((i) => i.level === 1)?.id);
