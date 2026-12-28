// SIMULATED DATABASE. It lives in memory and resets on every run.
// This file is correct and read-only.

export type Note = {
  id: string;
  ownerId: string; // the person who wrote it
  sharedWith: string[]; // people who may read it, but not change it
  text: string;
};

export const notes: Note[] = [
  { id: "n1", ownerId: "maya", sharedWith: [], text: "Buy oat milk" },
  { id: "n2", ownerId: "maya", sharedWith: ["dev"], text: "Trip plan: Goa in May" },
  { id: "n3", ownerId: "dev", sharedWith: [], text: "Locker code is 4417" },
  { id: "n4", ownerId: "dev", sharedWith: ["maya"], text: "Band practice at six" },
];
