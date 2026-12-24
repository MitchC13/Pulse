import { describe, expect, it } from "vitest";
import { toCsv, type ReportDef } from "./reports";

const def = {
  key: "t", title: "Test", area: "x", summary: "", source: "synthetic", basis: "synthetic", defaultDays: 30,
  tables: [{ key: "rows", title: "Rows", cols: [{ key: "name", label: "Name" }, { key: "amount", label: "Amount" }] }],
} as unknown as ReportDef;

const cells = (name: unknown, amount: unknown) =>
  toCsv(def, { rows: [{ name, amount }] }, "2027-01-01", "2027-01-31").split("\r\n")[6];

describe("report CSV formula safety", () => {
  it("neutralises formulas, including ones that start with a minus and a digit", () => {
    expect(cells("=1+1", 1)).toBe(`"'=1+1","1"`);
    expect(cells("-1+HYPERLINK(\"https://evil\")", 1)).toBe(`"'-1+HYPERLINK(""https://evil"")","1"`);
    expect(cells("@SUM(A1)", 1)).toBe(`"'@SUM(A1)","1"`);
    expect(cells("+cmd", 1)).toBe(`"'+cmd","1"`);
  });

  it("leaves plain numbers, negatives included, as numbers", () => {
    expect(cells("Acme", -250)).toBe(`"Acme","-250"`);
    expect(cells("Acme", "-12.50")).toBe(`"Acme","-12.50"`);
  });
});
