import { wait } from "sim";

// SIMULATED SERVER. Nothing here leaves your browser.
// This file is correct and read-only. Read it to learn the rules.

export type Profile = { name: string };

// Names nobody is allowed to take.
const RESERVED = ["admin", "root", "support"];

// Sends the profile to the server.
//   Accepted: the promise resolves with the profile that was stored.
//   Refused:  the promise rejects with an Error that has a readable message.
export async function saveProfile(profile: Profile): Promise<Profile> {
  await wait(); // pretend the network takes a moment

  if (profile.name.trim() === "") {
    throw new Error("A name is required.");
  }
  if (RESERVED.includes(profile.name.trim().toLowerCase())) {
    throw new Error("That name is reserved.");
  }
  return { name: profile.name.trim() };
}
