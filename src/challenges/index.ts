import { saved } from "./saved/meta";
import { cart } from "./cart/meta";
import { notes } from "./notes/meta";
import type { ChallengeMeta } from "../types";

export const unixLines = (text: string) => text.replace(/\r\n?/g, "\n");
/** Git on Windows may check the files out with Windows line endings. The editor uses \n, so without this every line would count as changed. */
export const clean = (c: ChallengeMeta): ChallengeMeta => ({ ...c, files: c.files.map((f) => ({ ...f, source: unixLines(f.source) })) });

export const challenges: ChallengeMeta[] = [saved, cart, notes].map(clean);
export const byId = (id: string) => challenges.find((c) => c.id === id);
