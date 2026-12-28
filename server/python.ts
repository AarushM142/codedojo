/**
 * Stub until F6 (Lane B). `null` means Python is off: /api/config then lists only `js`, and an assignment in Python is refused.
 * When F6 ships, `script` is the Pyodide loader and `readDir` the one folder the runner may read.
 */
export const python: { script: string; readDir: string } | null = null;
