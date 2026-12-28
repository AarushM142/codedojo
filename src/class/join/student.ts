/** What this browser keeps for a student: one entry per class joined, and which class is current. Storage can be edited by hand, so every entry is checked on read. */
const KEY = "code-dojo.class.v1";
const BROWSER_KEY = "code-dojo.browser.v1";

export interface SavedClass {
  classId: string;
  className: string;
  studentId: string;
  name: string;
  /** The code the student joined with, in capitals. */
  code: string;
  token: string;
}

interface Store { current: string | null; classes: SavedClass[] }

const EMPTY: Store = { current: null, classes: [] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[A-HJKMNP-Z2-9]{6}$/;
const TOKEN = /^[A-Za-z0-9_-]{40,100}$/;

const text = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max;

function checked(value: unknown): value is SavedClass {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return UUID.test(String(v.classId)) && UUID.test(String(v.studentId))
    && text(v.className, 80) && text(v.name, 60) && typeof v.code === "string" && CODE.test(v.code)
    && typeof v.token === "string" && TOKEN.test(v.token);
}

/** Damaged or edited storage is read as empty, and an entry that does not match its shape is dropped. */
function readStore(): Store {
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return EMPTY;
  }
  if (!raw) return EMPTY;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return EMPTY;
  }
  if (typeof parsed !== "object" || parsed === null) return EMPTY;
  const data = parsed as { current?: unknown; classes?: unknown };
  const classes = Array.isArray(data.classes) ? data.classes.filter(checked) : [];
  const current = classes.some((c) => c.classId === data.current) ? (data.current as string) : null;
  return { current, classes };
}

/** False when the browser will not keep it (storage off or full). The student can still use this visit. */
function writeStore(store: Store): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
    // Same name as ACCOUNT_EVENT in src/account.ts. It is written here, not imported, to avoid an import cycle.
    window.dispatchEvent(new Event("codedojo:account"));
    return true;
  } catch {
    return false;
  }
}

/** Saves a join for its class, replacing any earlier entry for that class, and makes it the current class. */
export function saveJoin(entry: SavedClass): boolean {
  const store = readStore();
  const classes = [...store.classes.filter((c) => c.classId !== entry.classId), entry];
  return writeStore({ current: entry.classId, classes });
}

/** Every class this browser has joined, the current one first. */
export function savedClasses(): SavedClass[] {
  const store = readStore();
  return [...store.classes].sort((x, y) => Number(y.classId === store.current) - Number(x.classId === store.current));
}

/** The saved entry for a class code, if this browser joined that class with it. */
export function savedFor(code: string): SavedClass | undefined {
  const wanted = code.trim().toUpperCase();
  return readStore().classes.find((c) => c.code === wanted);
}

/** The class the student is in on this browser, for the class page. */
export function currentClass(): SavedClass | undefined {
  const store = readStore();
  return store.classes.find((c) => c.classId === store.current);
}

/** Removes a class from this browser, for example after its sign-in was refused. */
export function forget(classId: string): void {
  const store = readStore();
  writeStore({
    current: store.current === classId ? null : store.current,
    classes: store.classes.filter((c) => c.classId !== classId),
  });
}

/** A random id kept in this browser. The server uses it only to count wrong codes. */
export function browserId(): string {
  try {
    const kept = localStorage.getItem(BROWSER_KEY);
    if (kept && kept.length >= 8 && kept.length <= 100) return kept;
    const made = crypto.randomUUID();
    localStorage.setItem(BROWSER_KEY, made);
    return made;
  } catch {
    // Storage is off: a new id each time, so the per-browser limit cannot build up. The per-address limit still applies.
    return crypto.randomUUID();
  }
}
