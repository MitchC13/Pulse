import { describe, expect, it } from "vitest";
import {
  cashBilledInMonth,
  cashRunway,
  computeScenario,
  type ContractLine,
  extendMonths,
  mrrAsOf,
  mrrBridge,
  paidCac,
  partnerCommission,
  simpleLtv,
  spendGate,
} from "./engine";
import { BASE_ASSUMPTIONS, BASE_MONTHS, EXPECTED_BASELINE as E } from "./seed-baseline";

const base = () => computeScenario({ assumptions: { ...BASE_ASSUMPTIONS }, months: structuredClone(BASE_MONTHS) });

describe("Fixture A: baseline reproduces the reconciled Q1 table", () => {
  const r = base();
  it("monthly gross collections, exit MRR, costs, profit, margin, CAD", () => {
    r.months.forEach((m, i) => {
      expect(m.gross_collections).toBe(E.gross[i]);
      expect(m.exit_mrr).toBe(E.exit_mrr[i]);
      expect(Math.round(m.total_operating_costs!)).toBe(E.costs_rounded[i]);
      expect(Math.round(m.operating_profit!)).toBe(E.profit_rounded[i]);
      expect(Number((m.operating_margin! * 100).toFixed(1))).toBe(E.margin_pct[i]);
      expect(Math.round(m.operating_profit_cad!)).toBe(E.cad_profit_rounded[i]);
      expect(m.missing).toEqual([]);
    });
  });
  it("line items match the table", () => {
    const [jan, feb, mar] = r.months;
    expect([jan.acquisition_revenue, feb.acquisition_revenue, mar.acquisition_revenue]).toEqual([28000, 42000, 56000]);
    expect([jan.recruiting_coaching_revenue, feb.recruiting_coaching_revenue, mar.recruiting_coaching_revenue]).toEqual([0, 997, 2991]);
    expect([jan.seo_revenue, feb.seo_revenue, mar.seo_revenue]).toEqual([2994, 7485, 11976]);
    expect([jan.isaac_direct, feb.isaac_direct, mar.isaac_direct].map((x) => Math.round(x ?? NaN))).toEqual([3571, 5357, 7143]);
    expect([jan.closer_commissions, feb.closer_commissions, mar.closer_commissions]).toEqual([3600, 5400, 7200]);
    expect([jan.partner_commissions, feb.partner_commissions, mar.partner_commissions]).toEqual([0, 1400, 2800]);
    expect(r.totals.isaac_direct).toBeCloseTo(16071.43, 2);
  });
  it("Q1 totals: 196,943 gross / 20,967 exit MRR / ~110,172 profit / 251,604 ARR", () => {
    expect(r.totals.gross_collections).toBe(E.q1.gross);
    expect(r.totals.exit_mrr).toBe(20967);
    expect(r.totals.exit_arr).toBe(E.q1.arr);
    expect(Math.round(r.totals.total_operating_costs!)).toBe(E.q1.costs_rounded);
    expect(Math.round(r.totals.operating_profit!)).toBe(E.q1.profit_rounded);
    expect(Number((r.totals.operating_margin! * 100).toFixed(1))).toBe(E.q1.margin_pct);
    expect(Math.round(r.totals.operating_profit_cad!)).toBe(E.q1.cad_profit_rounded);
    expect(r.totals.held_calls_needed).toBe(180); // 40/60/80
  });
});

describe("Fixture B: FX 1.40 → 1.25", () => {
  it("raises Isaac USD cost, lowers profit, leaves the CAD fee unchanged", () => {
    const b = base();
    const fx = computeScenario({ assumptions: { ...BASE_ASSUMPTIONS, fx_cad_per_usd: 1.25 }, months: BASE_MONTHS });
    expect(fx.totals.isaac_direct!).toBeGreaterThan(b.totals.isaac_direct!);
    expect(fx.totals.operating_profit!).toBeLessThan(b.totals.operating_profit!);
    expect(fx.months[0].isaac_direct).toBe(4000); // 10 × C$500 / 1.25
    expect(BASE_ASSUMPTIONS.isaac_per_install_cad).toBe(500);
  });
});

describe("Fixture C: SEO direct cost 500 → 600", () => {
  it("Feb cost +500, Mar +800, revenue unchanged", () => {
    const b = base();
    const c = computeScenario({ assumptions: { ...BASE_ASSUMPTIONS, seo_direct_cost_usd: 600 }, months: BASE_MONTHS });
    expect(c.months[1].total_operating_costs! - b.months[1].total_operating_costs!).toBeCloseTo(500, 2);
    expect(c.months[2].total_operating_costs! - b.months[2].total_operating_costs!).toBeCloseTo(800, 2);
    expect(c.totals.gross_collections).toBe(b.totals.gross_collections);
  });
});

describe("Fixture D: annual prepaid contract", () => {
  const line: ContractLine = { id: "l1", customer_id: "c1", amount_usd: 12000, quantity: 1, interval: "annual", start_date: "2027-02-01", end_date: null, status: "active" };
  it("contributes 1,000 MRR", () => expect(mrrAsOf([line], "2027-02-15")).toBe(1000));
  it("bills 12,000 cash once in the paid month, not monthly", () => {
    expect(cashBilledInMonth([line], "2027-02")).toBe(12000);
    expect(cashBilledInMonth([line], "2027-03")).toBe(0);
    expect(cashBilledInMonth([line], "2028-02")).toBe(12000);
  });
});

describe("Fixture E: cancellation effective next month", () => {
  const lines: ContractLine[] = [
    { id: "a", customer_id: "c1", amount_usd: 500, quantity: 1, interval: "monthly", start_date: "2027-01-01", end_date: "2027-03-01", status: "active" },
    { id: "b", customer_id: "c2", amount_usd: 1497, quantity: 1, interval: "monthly", start_date: "2027-01-01", end_date: null, status: "active" },
  ];
  it("MRR drops at the effective date only", () => {
    expect(mrrAsOf(lines, "2027-02-28")).toBe(1997);
    expect(mrrAsOf(lines, "2027-03-01")).toBe(1497);
  });
  it("bridge classifies churn; February snapshot is unchanged", () => {
    const br = mrrBridge(lines, "2027-02-15", "2027-03-15");
    expect(br).toMatchObject({ opening_mrr: 1997, churn: 500, closing_mrr: 1497, new: 0 });
    expect(br.opening_mrr + br.new + br.expansion - br.contraction - br.churn).toBe(br.closing_mrr);
    expect(mrrAsOf(lines, "2027-02-15")).toBe(1997);
  });
  it("bridge: upgrade is expansion, new customer is new", () => {
    const l2: ContractLine[] = [
      { id: "a", customer_id: "c1", amount_usd: 500, quantity: 1, interval: "monthly", start_date: "2027-01-01", end_date: "2027-02-01", status: "active" },
      { id: "a2", customer_id: "c1", amount_usd: 997, quantity: 1, interval: "monthly", start_date: "2027-02-01", end_date: null, status: "active" },
      { id: "n", customer_id: "c9", amount_usd: 1497, quantity: 1, interval: "monthly", start_date: "2027-02-10", end_date: null, status: "active" },
    ];
    expect(mrrBridge(l2, "2027-01-15", "2027-02-15")).toMatchObject({ opening_mrr: 500, new: 1497, expansion: 497, closing_mrr: 2494 });
  });
});

describe("Fixture F: partner bulk vs co-sell", () => {
  it("bulk seat at $2,800 never adds an affiliate payout", () => {
    expect(partnerCommission({ sale_id: "s", model: "bulk", net_collected_usd: 2800 }, 0.2).commission).toBe(0);
  });
  it("co-sell earns 20%; a refund generates a negative adjustment", () => {
    expect(partnerCommission({ sale_id: "s", model: "co_sell", net_collected_usd: 3500 }, 0.2).commission).toBe(700);
    const r = partnerCommission({ sale_id: "s", model: "co_sell", net_collected_usd: 0, refunded_usd: 3500 }, 0.2);
    expect(r.adjustment).toBe(-700);
    expect(r.commission).toBe(0);
  });
});

describe("Fixture G: zero attributed paid sales", () => {
  it("CAC is null and the spend gate cannot auto-pass", () => {
    expect(paidCac(5000, 0)).toBeNull();
    const g = spendGate({ paid_spend_usd: 5000, paid_attributed_customers: 0, weeks_positive_contribution: 4, cac_ceiling_usd: 1000, data_is_stale: false });
    expect(g.pass).toBe(false);
    expect(g.cac).toBeNull();
  });
  it("passes only with fresh data, CAC under ceiling and 4 positive weeks", () => {
    expect(spendGate({ paid_spend_usd: 5000, paid_attributed_customers: 8, weeks_positive_contribution: 4, cac_ceiling_usd: 1000, data_is_stale: false }).pass).toBe(true);
    expect(spendGate({ paid_spend_usd: 5000, paid_attributed_customers: 8, weeks_positive_contribution: 4, cac_ceiling_usd: 1000, data_is_stale: true }).pass).toBe(false);
  });
});

describe("Fixture H: unknown inputs invalidate exact profit", () => {
  it("unknown overhead → profit null, flagged as missing, never zero", () => {
    const months = structuredClone(BASE_MONTHS);
    months[1].fixed_overhead_usd = null;
    const r = computeScenario({ assumptions: BASE_ASSUMPTIONS, months });
    expect(r.months[1].operating_profit).toBeNull();
    expect(r.months[1].missing).toContain("fixed_overhead_usd");
    expect(r.months[0].operating_profit).not.toBeNull();
    expect(r.totals.operating_profit).toBeNull();
    expect(r.warnings.join(" ")).toMatch(/Unknown is not zero/);
  });
  it("unknown FX → Isaac cost and profit null", () => {
    const r = computeScenario({ assumptions: { ...BASE_ASSUMPTIONS, fx_cad_per_usd: null }, months: BASE_MONTHS });
    expect(r.months[0].isaac_direct).toBeNull();
    expect(r.months[0].operating_profit).toBeNull();
    expect(r.months[0].gross_collections).toBe(38994);
  });
});

describe("Registry helpers", () => {
  it("LTV examples: MLO 17,982 and brokerage 14,967", () => {
    expect(simpleLtv(3500, 11, 500, 6, 1497)).toBe(17982);
    expect(simpleLtv(4000, 11, 997)).toBe(14967);
  });
  it("runway undefined when not burning", () => {
    expect(cashRunway(50000, 0)).toBeNull();
    expect(cashRunway(50000, -100)).toBeNull();
    expect(cashRunway(50000, 10000)).toBe(5);
  });
  it("extends to 24 months without mutating the base", () => {
    const ext = extendMonths(BASE_MONTHS, 24);
    expect(ext).toHaveLength(24);
    expect(ext[23].period).toBe("2028-12");
    expect(BASE_MONTHS).toHaveLength(3);
  });
});
