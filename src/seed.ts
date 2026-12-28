/** A small repeatable hash. It only spreads things out: it protects nothing. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  return h >>> 0;
}

/** The same list in an order that depends only on the seed. */
export const shuffled = <T,>(list: T[], seed: string, name: (t: T) => string): T[] =>
  [...list].sort((a, b) => hash(seed + name(a)) - hash(seed + name(b)));
