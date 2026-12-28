import type { LibraryItem } from "../types";
import { items as loops } from "./loops";
import { items as conditions } from "./conditions";
import { items as arrays } from "./arrays";
import { items as strings } from "./strings";
import { items as objects } from "./objects";
import { items as recursion } from "./recursion";
import { items as searching } from "./searching";
import { items as sorting } from "./sorting";
import { items as numbers } from "./numbers";

export const library: LibraryItem[] = [...loops, ...conditions, ...arrays, ...strings, ...objects, ...recursion, ...searching, ...sorting, ...numbers];
