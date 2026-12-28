/** One CSV cell. Text that starts like a formula gets a quote mark in front, so a spreadsheet never runs it. */
export function cell(v: unknown): string {
  const s = String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`;
}

/** A whole CSV file: a byte order mark so spreadsheets read accents, and CRLF line ends. */
export function csvText(rows: unknown[][]): string {
  return "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\r\n");
}
