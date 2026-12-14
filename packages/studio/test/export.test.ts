import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "../src/export.js";

describe("CSV export", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(toCsv(["a", "b"], [["x, y", 'say "hi"'], ["line\nbreak", null]])).toBe('a,b\r\n"x, y","say ""hi"""\r\n"line\nbreak",\r\n');
  });
  it("neutralises spreadsheet formulas but keeps negative numbers", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+61 400")).toBe("'+61 400");
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell(42)).toBe("42");
  });
});
