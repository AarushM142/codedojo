import { diffLines } from "diff";
import type { FileMap, SnippetLine } from "./types";

export interface Hunk { file: string; index: number; removed: string; added: string; before: string; after: string }

const lines = (s: string) => (s === "" ? [] : s.replace(/\n$/, "").split("\n"));

/** Groups neighbouring removed and added lines into one change, with nearby context. */
export function hunksOf(file: string, original: string, current: string): Hunk[] {
  const parts = diffLines(original, current);
  const out: Hunk[] = [];
  parts.forEach((p, i) => {
    if (!p.added && !p.removed) return;
    const last = out[out.length - 1];
    if (last && i > 0 && (parts[i - 1].added || parts[i - 1].removed)) {
      if (p.added) last.added += p.value; else last.removed += p.value;
      return;
    }
    out.push({
      file, index: out.length,
      removed: p.removed ? p.value : "", added: p.added ? p.value : "",
      before: i > 0 ? parts[i - 1].value : "", after: "",
    });
  });
  let h = -1, open = false;
  for (const p of parts) {
    if (p.added || p.removed) { if (!open) { h++; open = true; } }
    else { if (open) out[h].after = p.value; open = false; }
  }
  return out;
}

/** The current file with exactly one change put back to how it was. */
export function revertHunk(original: string, current: string, index: number): string {
  let h = -1, open = false, text = "";
  for (const p of diffLines(original, current)) {
    if (p.added || p.removed) {
      if (!open) { h++; open = true; }
      if (h === index ? p.removed : p.added) text += p.value;
    } else { open = false; text += p.value; }
  }
  return text;
}

export function hunkSnippet(h: Hunk, context = 2): SnippetLine[] {
  return [
    ...lines(h.before).slice(-context).map((text) => ({ type: "ctx" as const, text })),
    ...lines(h.removed).map((text) => ({ type: "del" as const, text })),
    ...lines(h.added).map((text) => ({ type: "add" as const, text })),
    ...lines(h.after).slice(0, context).map((text) => ({ type: "ctx" as const, text })),
  ];
}

/** Lines added plus lines removed, ignoring blank ones. */
export function changedLines(original: FileMap, current: FileMap): number {
  let n = 0;
  for (const file of Object.keys(original)) {
    for (const h of hunksOf(file, original[file], current[file] ?? "")) {
      const count = (s: string) => lines(s).filter((l) => l.trim()).length;
      n += Math.max(count(h.added), count(h.removed));
    }
  }
  return n;
}
