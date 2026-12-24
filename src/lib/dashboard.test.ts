import { describe, expect, it } from "vitest";
import { firstPlanMonth, inPeriod, monthlyValue, parsePeriod, periodRange, planValue, recentMonths, sumByCurrency } from "./dashboard";

describe("periodRange", () => {
  it("covers the calendar month", () => {
    expect(periodRange("month", "2027-02-14")).toEqual({ kind: "month", from: "2027-02-01", to: "2027-02-28", months: ["2027-02"], label: "Feb 2027" });
  });
  it("handles leap years", () => {
    expect(periodRange("month", "2028-02-03").to).toBe("2028-02-29");
  });
  it("covers the calendar quarter", () => {
    const q = periodRange("quarter", "2026-12-24");
    expect(q).toMatchObject({ from: "2026-10-01", to: "2026-12-31", months: ["2026-10", "2026-11", "2026-12"], label: "Q4 2026" });
  });
  it("runs year to date up to today", () => {
    const y = periodRange("ytd", "2027-03-09");
    expect(y).toMatchObject({ from: "2027-01-01", to: "2027-03-09", months: ["2027-01", "2027-02", "2027-03"], label: "Jan–Mar 2027" });
  });
  it("defaults unknown input to this month", () => {
    expect(parsePeriod("decade")).toBe("month");
    expect(parsePeriod(undefined)).toBe("month");
    expect(parsePeriod("ytd")).toBe("ytd");
  });
});

describe("inPeriod", () => {
  const p = { from: "2027-01-01", to: "2027-01-31" };
  it("compares the date part of timestamps", () => {
    expect(inPeriod("2027-01-31T23:10:00Z", p)).toBe(true);
    expect(inPeriod("2027-02-01", p)).toBe(false);
    expect(inPeriod(null, p)).toBe(false);
  });
});

describe("recentMonths", () => {
  it("crosses the year boundary, oldest first", () => {
    expect(recentMonths("2027-02-10", 4)).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("planValue", () => {
  const targets = [
    { metric_key: "held_qualified_calls", period: "2027-01", target: 20 },
    { metric_key: "held_qualified_calls", period: "2027-02", target: 30 },
    { metric_key: "exit_mrr", period: "2027-01", target: 5000 },
    { metric_key: "exit_mrr", period: "2027-02", target: 8000 },
    { metric_key: "acquisition_installs", period: "2027-01", target: 4 },
    { metric_key: "recruiting_installs", period: "2027-01", target: 1 },
    { metric_key: "paid_cac", period: "2027-01", target: null },
  ];
  it("adds flows across the period", () => {
    expect(planValue(targets, "held_qualified_calls", ["2027-01", "2027-02", "2027-03"], "sum")).toBe(50);
  });
  it("takes the latest level in the period, not a sum", () => {
    expect(planValue(targets, "exit_mrr", ["2027-01", "2027-02", "2027-03"], "last")).toBe(8000);
  });
  it("combines several metrics", () => {
    expect(planValue(targets, ["acquisition_installs", "recruiting_installs"], ["2027-01"], "sum")).toBe(5);
  });
  it("is unknown, not zero, when the period has no plan", () => {
    expect(planValue(targets, "held_qualified_calls", ["2026-12"], "sum")).toBeNull();
    expect(planValue(targets, "paid_cac", ["2027-01"], "sum")).toBeNull();
  });
  it("finds when the plan starts, ignoring quarter rows", () => {
    expect(firstPlanMonth([...targets, { metric_key: "x", period: "2026-Q4", target: 1 }])).toBe("2027-01");
    expect(firstPlanMonth([])).toBeNull();
  });
});

describe("money helpers", () => {
  it("keeps currencies apart", () => {
    expect(sumByCurrency([{ amount: 100.1, currency: "USD" }, { amount: 50, currency: "CAD" }, { amount: 0.2, currency: "USD" }])).toEqual({ USD: 100.3, CAD: 50 });
  });
  it("counts only recurring billing as monthly value", () => {
    expect(monthlyValue("monthly", 500)).toBe(500);
    expect(monthlyValue("annual", 1200)).toBe(100);
    expect(monthlyValue("one_time", 3500)).toBe(0);
    expect(monthlyValue("production", 9000)).toBe(0);
  });
});
