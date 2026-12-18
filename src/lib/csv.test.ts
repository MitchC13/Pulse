import { describe, expect, it } from "vitest";
import { guessMapping, parseCsv, toImportRows } from "./csv";
import { utcToZonedInput, zonedToUtcISO } from "./format";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, commas, CRLF and a BOM", () => {
    const rows = parseCsv('\uFEFFName,Email,Notes\r\n"Doe, Jane",jane@x.com,"said ""hi"""\r\nBob,,\r\n\r\n');
    expect(rows).toEqual([
      ["Name", "Email", "Notes"],
      ["Doe, Jane", "jane@x.com", 'said "hi"'],
      ["Bob", "", ""],
    ]);
  });
  it("keeps line breaks inside quoted fields", () => {
    expect(parseCsv('a,b\n"line1\nline2",x')).toEqual([["a", "b"], ["line1\nline2", "x"]]);
  });
  it("reads semicolon-separated files", () => {
    expect(parseCsv("Name;Email\nAl;al@x.com")).toEqual([["Name", "Email"], ["Al", "al@x.com"]]);
  });
});

describe("import mapping", () => {
  it("recognises a HighLevel-style export", () => {
    const m = guessMapping(["Contact Id", "First Name", "Last Name", "Email", "Phone", "Business Name", "Tags"]);
    expect(m.external_id).toBe(0);
    expect(m.first_name).toBe(1);
    expect(m.last_name).toBe(2);
    expect(m.full_name).toBe(-1);
    expect(m.organization).toBe(5);
  });
  it("joins first and last names and leaves blanks out", () => {
    const m = guessMapping(["First Name", "Last Name", "Email", "Phone"]);
    const rows = toImportRows([["Jane", "Doe", "JANE@x.com", ""]], m, "prospect");
    expect(rows[0]).toEqual({ status: "prospect", full_name: "Jane Doe", email: "JANE@x.com" });
  });
});

describe("business-timezone times", () => {
  it("reads datetime-local as Toronto time, across daylight saving", () => {
    expect(zonedToUtcISO("2026-01-20T14:30")).toBe("2026-01-20T19:30:00.000Z"); // EST, UTC-5
    expect(zonedToUtcISO("2026-07-20T14:30")).toBe("2026-07-20T18:30:00.000Z"); // EDT, UTC-4
    expect(zonedToUtcISO("not a date")).toBeNull();
  });
  it("round-trips", () => {
    expect(utcToZonedInput("2026-07-20T18:30:00.000Z")).toBe("2026-07-20T14:30");
  });
});
