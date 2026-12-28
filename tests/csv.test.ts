import { describe, expect, it } from "vitest";
import { cell, csvText } from "../src/csv";

describe("CSV cells", () => {
  it("quotes text and doubles the quotes inside it", () => {
    expect(cell('say "hi"')).toBe('"say ""hi"""');
  });
  it("writes numbers and empty text as quoted text", () => {
    expect(cell(3)).toBe('"3"');
    expect(cell("")).toBe('""');
  });
  it("keeps a cell that starts like a formula as text", () => {
    for (const s of ["=1+1", "+cmd", "-2", "@SUM", "\tx", "\rx"]) expect(cell(s)).toBe(`"'${s.replace(/"/g, '""')}"`);
  });
  it("leaves commas and line breaks inside the quotes", () => {
    expect(cell("a,b\nc")).toBe('"a,b\nc"');
  });
});

describe("CSV file", () => {
  it("starts with a byte order mark and uses CRLF line ends", () => {
    const text = csvText([["Student", "Verdict"], ["Ana", "Defended"]]);
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(1)).toBe('"Student","Verdict"\r\n"Ana","Defended"');
  });
});
