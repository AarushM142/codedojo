// What the menu and the settings page need to know about sign-in. It reads this browser's storage only, so the home page
// never loads Supabase or the class area. Only whether a session is stored is checked: no value is read or shown.
import { savedClasses } from "./class/join/student";

export interface Account { teacher: boolean; student: boolean }

/** A message for the teach page, shown on arrival. */
export interface Notice { tone: "alert" | "status"; text: string }

/** Whether this browser holds a teacher's Supabase session. Only the key names are looked at. */
export function teacherStored(): boolean {
  try {
    return Object.keys(localStorage).some((key) => /^sb-.*-auth-token$/.test(key));
  } catch {
    return false;
  }
}

export function currentAccount(): Account {
  return { teacher: teacherStored(), student: savedClasses().length > 0 };
}

/** Tells this tab that the sign-in state may have changed. Other tabs get a `storage` event instead. */
export function announceAccount(): void {
  window.dispatchEvent(new Event("codedojo:account"));
}

/** Calls `listener` on every change: in this tab, in another tab, or when the address changes. Returns the way to stop. */
export function onAccountChange(listener: () => void): () => void {
  const events = ["codedojo:account", "storage", "hashchange"];
  for (const name of events) addEventListener(name, listener);
  return () => { for (const name of events) removeEventListener(name, listener); };
}

let pending: Notice | null = null;

/** Leaves a message for the teach page. It is shown once, by the next teach page that opens. */
export function sayOnNextPage(notice: Notice): void {
  pending = notice;
}

export function takeNotice(): Notice | null {
  const notice = pending;
  pending = null;
  return notice;
}
