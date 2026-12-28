import type { ChallengeMeta } from "../../types";
import app from "./files/App.tsx?raw";
import server from "./files/server.ts?raw";
import db from "./files/db.ts?raw";

export const notes: ChallengeMeta = {
  id: "notes",
  title: "Someone else’s notes",
  difficulty: 7,
  minutes: 20,
  topic: "Access control",
  report: "I typed n3 into the box out of curiosity and read another person’s locker code. I think I could have changed it too.",
  reproduce: ["You are signed in as Maya", "Type n3 and press Open", "Dev’s private note appears, and you can save over it"],
  task: "Make the server decide who may do what. Owners can read and change their notes. People a note is shared with can read it, but not change it. Everyone else is refused, and the refusal gives nothing away.",
  note: "The server here is simulated: it runs in your browser so you can practise. In a real product this check has to run on a real server.",
  hints: [
    "Being signed in and being allowed are two different questions. Which one does getNote ask?",
    "Compare getNote with listNotes just above it. One of them already knows who may see a note.",
    "Reading and changing have different rules. In updateNote, check the rule before anything is stored, and do not send the note back with a refusal.",
  ],
  lesson: "Checking that someone is signed in is not checking that the thing is theirs. This gap is called broken object level authorization.",
  typicalLines: 8,
  entry: "App.tsx",
  files: [
    { name: "server.ts", source: server, editable: true },
    { name: "App.tsx", source: app, editable: false },
    { name: "db.ts", source: db, editable: false },
  ],
};
