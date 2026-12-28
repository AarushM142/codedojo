import { notes, type Note } from "./db";

// SIMULATED SERVER. In a real product this file would run on a server,
// where users cannot change it. Here it runs in your browser so you can
// practise. Treat everything in App.tsx as something a visitor controls.

// Who is asking. null means nobody is signed in.
// Pretend a login system has already checked this.
export type Session = { userId: string } | null;

// Every reply has a status, like a real web server:
//   200 fine    401 not signed in    403 not allowed    404 not found
export type Reply = { status: number; note?: Note; error?: string };

// All the notes this person may see: their own, and ones shared with them.
export function listNotes(session: Session): Note[] {
  if (!session) return [];
  return notes.filter(
    (note) => note.ownerId === session.userId || note.sharedWith.includes(session.userId),
  );
}

// Reads one note by its id.
export function getNote(session: Session, id: string): Reply {
  // Nobody is signed in, so stop here.
  if (!session) return { status: 401, error: "Please sign in." };

  // Look the note up.
  const note = notes.find((item) => item.id === id);
  if (!note) return { status: 404, error: "No such note." };

  // Only the owner and people it is shared with may read it.
  if (note.ownerId !== session.userId && !note.sharedWith.includes(session.userId)) {
    return { status: 403, error: "This note is not yours." };
  }

  // Send it back.
  return { status: 200, note };
}

// Replaces the text of one note.
export function updateNote(session: Session, id: string, text: string): Reply {
  // Nobody is signed in, so stop here.
  if (!session) return { status: 401, error: "Please sign in." };

  // Look the note up.
  const note = notes.find((item) => item.id === id);
  if (!note) return { status: 404, error: "No such note." };

  // Only the owner may change it.
  if (note.ownerId !== session.userId) {
    return { status: 403, error: "Only the owner can change this note." };
  }

  // Store the new text and send the note back.
  note.text = text;
  return { status: 200, note };
}
