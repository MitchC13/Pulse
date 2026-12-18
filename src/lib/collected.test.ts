import { describe, expect, it } from "vitest";
import { summarizeCollected } from "./collected";

describe("collected revenue", () => {
  const rows = [
    { amount: 297, currency: "CAD", month: "2025-01", offer_id: "TLD-COACH", payments: 1 },
    { amount: 297, currency: "CAD", month: "2026-12", offer_id: "TLD-COACH", payments: 1 },
    { amount: 3500, currency: "USD", month: "2026-01", offer_id: "TLD-ACQ", payments: 2 },
    { amount: 100.1, currency: "USD", month: "2025-12", offer_id: null, payments: 1 },
  ];
  const s = summarizeCollected(rows, "2026-12-18", { customers: 3, first: "2025-01-15" });
  it("keeps currencies apart and counts the last 12 months from this month back", () => {
    expect(s.lifetime).toEqual({ CAD: 594, USD: 3600.1 });
    expect(s.last12).toEqual({ CAD: 297, USD: 3500 });
    expect(s.thisMonth).toEqual({ CAD: 297 });
    expect(s.months).toHaveLength(12);
    expect(s.months[0].month).toBe("2026-12");
    expect(s.months[11].month).toBe("2026-01");
    expect(s.months[11].byCurrency).toEqual({ USD: 3500 });
    expect(s.customers).toBe(3);
    expect(s.first).toBe("2025-01-15");
    expect(s.currencies).toEqual(["CAD", "USD"]);
    expect(s.payments).toBe(5);
    expect(s.months[11].payments).toBe(2);
    expect(s.byOffer.find((o) => o.offer_id === "TLD-COACH")).toMatchObject({ payments: 2, byCurrency: { CAD: 594 } });
  });
  it("is empty, not zero-filled with fake numbers, when nothing is confirmed", () => {
    const e = summarizeCollected([], "2026-12-18", { customers: 0, first: null });
    expect(e.lifetime).toEqual({});
    expect(e.first).toBeNull();
  });
});
