import { useState } from "react";
import { getNote, listNotes, updateNote, type Reply } from "./server";

// The page a visitor sees. This file is read-only: the fix does not
// belong here, because a visitor can change or skip anything on the page.

// Maya is signed in.
const session = { userId: "maya" };

export default function App() {
  const [id, setId] = useState("n1"); // the note id typed in the box
  const [reply, setReply] = useState<Reply | null>(null); // the last answer
  const [draft, setDraft] = useState(""); // the text being edited

  // Ask the server for whatever id was typed.
  function open() {
    const next = getNote(session, id);
    setReply(next);
    setDraft(next.note ? next.note.text : "");
  }

  // Ask the server to store the edited text.
  function save() {
    setReply({ ...updateNote(session, id, draft) });
  }

  return (
    <main>
      <h1>Maya's notes</h1>
      <ul>
        {listNotes(session).map((note) => (
          <li key={note.id}>
            {note.id}: {note.text}
            {note.ownerId !== session.userId && " (shared with you)"}
          </li>
        ))}
      </ul>

      <label htmlFor="id">Open a note by id</label>
      <input id="id" value={id} onChange={(event) => setId(event.target.value)} />
      <button onClick={open}>Open</button>

      {reply && <p role="status">Server says {reply.status}{reply.error ? ": " + reply.error : ""}</p>}
      {reply?.note && (
        <>
          <p>Owner: {reply.note.ownerId}</p>
          <label htmlFor="text">Text</label>
          <input id="text" value={draft} onChange={(event) => setDraft(event.target.value)} />
          <button onClick={save}>Save text</button>
        </>
      )}
    </main>
  );
}
