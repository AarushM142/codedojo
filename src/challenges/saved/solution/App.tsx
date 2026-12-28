import { useState } from "react";
import { saveProfile } from "./api";

// A small profile page: type a display name, press Save.

// The save button moves through these states:
//   "idle"   nothing is happening
//   "saving" we are waiting for the server
//   "saved"  the server accepted the change
type Status = "idle" | "saving" | "saved";

export default function App() {
  // What is typed in the box right now. Changes on every key press.
  const [draft, setDraft] = useState("Asha");

  // The name shown in the greeting. This should be a name the server accepted.
  const [savedName, setSavedName] = useState("Asha");

  // Which state the save button is in.
  const [status, setStatus] = useState<Status>("idle");

  // The message from the server when it refuses. null means no error to show.
  const [error, setError] = useState<string | null>(null);

  // Runs when Save is pressed.
  async function handleSave() {
    // Show "Saving..." and lock the button so it cannot be pressed twice.
    setStatus("saving");
    setError(null);

    try {
      // Send the new name to the server. See api.ts for what can happen.
      await saveProfile({ name: draft });

      // Update the greeting and tell the user it worked.
      setSavedName(draft);
      setStatus("saved");
    } catch (err) {
      // The server refused: show its reason and unlock the button.
      setError((err as Error).message);
      setStatus("idle");
    }
  }

  return (
    <main>
      {/* The greeting uses savedName, not draft, so it ignores typing. */}
      <h1>Hello, {savedName}</h1>

      <label htmlFor="name">Display name</label>
      <input
        id="name"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />

      {/* The button is disabled while a save is in progress. */}
      <button onClick={handleSave} disabled={status === "saving"}>
        {status === "saving" ? "Saving..." : "Save"}
      </button>

      {/* At most one of these two lines should be on screen. */}
      {status === "saved" && <p role="status">Saved!</p>}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
