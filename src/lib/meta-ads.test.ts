import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { parseMetaExport, readDay, readNumber } from "./meta-ads";

const parse = (csv: string) => parseMetaExport(parseCsv(csv));

describe("readNumber / readDay", () => {
  it("reads money and counts the way Ads Manager writes them", () => {
    expect(readNumber("1,234.50")).toBe(1234.5);
    expect(readNumber("$12")).toBe(12);
    expect(readNumber("CA$9.99")).toBe(9.99);
    expect(readNumber("")).toBeNull();
    expect(readNumber("—")).toBeNull();
    expect(readNumber("abc")).toBeNaN();
  });
  it("accepts ISO dates only and rejects impossible ones", () => {
    expect(readDay("2027-01-05")).toBe("2027-01-05");
    expect(readDay("2027/1/5")).toBe("2027-01-05");
    expect(readDay("01/05/2027")).toBeNull();
    expect(readDay("2027-02-30")).toBeNull();
  });
});

describe("parseMetaExport", () => {
  it("reads a campaign-by-day export with currency in the header", () => {
    const r = parse(
      [
        "Reporting starts,Reporting ends,Campaign name,Campaign ID,Day,Amount spent (USD),Impressions,Link clicks,Leads",
        "2027-01-01,2027-01-31,TLD Acquisition,120211,2027-01-05,\"1,000.10\",5000,80,4",
        "2027-01-01,2027-01-31,TLD Acquisition,120211,2027-01-06,99.90,4800,,",
        "2027-01-01,2027-01-31,,,,1100.00,9800,150,4",
      ].join("\n"),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.currency).toBe("USD");
    expect(r.level).toBe("campaign");
    expect(r.rows).toEqual([
      { key: "id:120211", meta_id: "120211", name: "TLD Acquisition", day: "2027-01-05", spend: "1000.10", impressions: "5000", clicks: "80", leads: "4" },
      { key: "id:120211", meta_id: "120211", name: "TLD Acquisition", day: "2027-01-06", spend: "99.90", impressions: "4800", clicks: "0", leads: "0" },
    ]);
    expect(r.ignored.blankName).toBe(1); // the totals line
    expect(r.totalCents).toBe(110000);
    expect([r.dateFrom, r.dateTo]).toEqual(["2027-01-05", "2027-01-06"]);
  });

  it("adds ad-set rows up to the campaign, without float drift", () => {
    const r = parse(
      ["Campaign name,Ad set name,Day,Amount spent (CAD),Impressions", "Recruit,A,2027-01-05,0.10,1", "Recruit,B,2027-01-05,0.20,2", "Recruit,C,2027-01-05,0.30,3"].join("\n"),
    );
    expect(r.ok && r.level).toBe("ad set");
    if (!r.ok) return;
    expect(r.currency).toBe("CAD");
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ key: "name:recruit", spend: "0.60", impressions: "6", clicks: null, leads: null });
  });

  it("leaves leads unknown when the file has no lead column, and uses lead Results when it does", () => {
    const none = parse("Campaign name,Day,Amount spent (USD)\nA,2027-01-05,10");
    expect(none.ok && none.rows[0].leads).toBeNull();
    const results = parse(
      ["Campaign name,Day,Amount spent (USD),Results,Result indicator", "A,2027-01-05,10,3,actions:onsite_conversion.lead_grouped", "B,2027-01-05,10,40,actions:link_click"].join("\n"),
    );
    expect(results.ok).toBe(true);
    if (!results.ok) return;
    expect(results.rows.find((x) => x.name === "A")?.leads).toBe("3");
    expect(results.rows.find((x) => x.name === "B")?.leads).toBeNull();
  });

  it("uses Reporting starts when each row is a single day", () => {
    const r = parse("Campaign name,Reporting starts,Reporting ends,Amount spent (USD)\nA,2027-01-05,2027-01-05,10");
    expect(r.ok && r.rows[0].day).toBe("2027-01-05");
  });

  it("explains what to change when the export is the wrong shape", () => {
    const noDay = parse("Campaign name,Reporting starts,Reporting ends,Amount spent (USD)\nA,2027-01-01,2027-01-31,10");
    expect(noDay.ok).toBe(false);
    expect(!noDay.ok && noDay.error).toMatch(/By time → Day/);
    expect(parse("Campaign name,Amount spent (USD)\nA,10").ok).toBe(false);
    expect(parse("Ad name,Day,Amount spent (USD)\nA,2027-01-05,10").ok).toBe(false);
    const eur = parse("Campaign name,Day,Amount spent (EUR)\nA,2027-01-05,10");
    expect(!eur.ok && eur.error).toMatch(/EUR/);
    const mixed = parse("Campaign name,Day,Amount spent,Currency\nA,2027-01-05,10,USD\nB,2027-01-05,10,CAD");
    expect(!mixed.ok && mixed.error).toMatch(/mixes currencies/);
  });

  it("skips rows it can't read and says so, instead of guessing", () => {
    const r = parse("Campaign name,Day,Amount spent\nA,05/01/2027,10\nA,2027-01-06,ten\nA,2027-01-07,5");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.currency).toBeNull(); // the wizard asks
    expect(r.ignored).toEqual({ blankName: 0, badDate: 1, badNumber: 1 });
    expect(r.examples.badDate).toBe("05/01/2027");
    expect(r.rows).toHaveLength(1);
  });
});
