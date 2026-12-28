import type { ChallengeMeta } from "../../types";
import app from "./files/App.tsx?raw";
import api from "./files/api.ts?raw";

export const saved: ChallengeMeta = {
  id: "saved",
  title: "“Saved!” but it wasn’t",
  difficulty: 3,
  minutes: 10,
  topic: "Promises and errors",
  report: "I changed my display name to admin. The page said Saved! and greeted me as admin. After a refresh my old name was back.",
  reproduce: ["Type admin in the name box", "Press Save", "The page says Saved!, but the server refused"],
  task: "Make the page tell the truth. Show Saved! only after the server accepts the name. When it refuses, show its reason. When a later save works, the old reason must go away.",
  hints: [
    "Try the name admin in the preview and watch the log under it. An error is happening. Who is supposed to receive it?",
    "saveProfile returns a promise. Look at what handleSave does between starting that promise and announcing success.",
    "A catch block only sees a rejected promise if the code inside try waited for it. Once that works, check what clears the error when the next save succeeds.",
  ],
  lesson: "A try/catch around a promise nobody waits for catches nothing. AI-written code often looks right here because the happy path works.",
  typicalLines: 3,
  entry: "App.tsx",
  files: [
    { name: "App.tsx", source: app, editable: true },
    { name: "api.ts", source: api, editable: false },
  ],
};
