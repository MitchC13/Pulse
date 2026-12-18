/**
 * PULSE HQ finance & projection engine.
 *
 * One shared, pure calculation library used by the server for every
 * forecast, scenario and KPI. Rules (03-Finance-and-KPI-Engine.md):
 *  - exact Decimal math, round only for presentation
 *  - unknown inputs are `null`, never silently zero; anything derived from an
 *    unknown input is itself `null` and reported in `missing`
 *  - forecasts never write actuals
 */
import Decimal from "decimal.js";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export const CALC_VERSION = "pulse-fin-1.0.0";

export type Num = number | null;

/** Versioned assumptions for one scenario (USD unless suffixed _cad). */
export interface Assumptions {
  acquisition_price_usd: Num;
  recruiting_price_usd: Num;
  acquisition_coaching_price_usd: Num;
  recruiting_coaching_price_usd: Num;
  seo_price_usd: Num;
  fx_cad_per_usd: Num;
  isaac_per_install_cad: Num;
  /** Whether Isaac's per-install fee also applies to Recruiting (model assumption). */
  isaac_fee_applies_to_recruiting: boolean;
  acquisition_coaching_direct_cost_usd: Num;
  recruiting_coaching_direct_cost_usd: Num;
  seo_direct_cost_usd: Num;
  closer_commission_rate: Num;
  partner_commission_rate: Num;
  partner_bulk_price_usd: Num;
  cash_reserve_usd: Num;
  paid_cac_ceiling_usd: Num;
  seo_min_gross_margin: Num;
  held_call_close_rate: Num;
  coaching_delay_days: Num;
}

/** Monthly drivers for one period. */
export interface MonthDrivers {
  period: string; // YYYY-MM
  acquisition_installs: Num;
  recruiting_installs: Num;
  active_acquisition_coaching: Num;
  active_recruiting_coaching: Num;
  active_seo_accounts: Num;
  partner_acquisition_sales_included: Num;
  acquisition_ads_usd: Num;
  recruiting_ads_usd: Num;
  fixed_overhead_usd: Num;
  incremental_tools_usd: Num;
  sdr_pilot_usd: Num;
  event_budget_usd: Num;
}

export interface ScenarioInput {
  assumptions: Assumptions;
  months: MonthDrivers[];
}

export const REVENUE_LINES = [
  ["acquisition_revenue", "Acquisition revenue"],
  ["recruiting_revenue", "Recruiting revenue"],
  ["acquisition_coaching_revenue", "Acquisition coaching"],
  ["recruiting_coaching_revenue", "Recruiting coaching"],
  ["seo_revenue", "SEO/AEO recurring"],
] as const;

export const COST_LINES = [
  ["ads", "Ads"],
  ["isaac_direct", "Isaac direct costs"],
  ["acquisition_coaching_fulfilment", "Acquisition coaching fulfilment"],
  ["recruiting_coaching_fulfilment", "Recruiting coaching fulfilment"],
  ["seo_fulfilment", "SEO fulfilment"],
  ["closer_commissions", "Closer commissions"],
  ["partner_commissions", "Partner commissions"],
  ["fixed_overhead", "Fixed overhead"],
  ["extra_tools", "Extra tools"],
  ["sdr_pilot", "SDR pilot"],
  ["event", "Event"],
] as const;

export type RevenueKey = (typeof REVENUE_LINES)[number][0];
export type CostKey = (typeof COST_LINES)[number][0];

export type MonthResult = {
  period: string;
  gross_collections: Num;
  exit_mrr: Num;
  total_operating_costs: Num;
  operating_profit: Num;
  operating_margin: Num; // 0..1
  operating_profit_cad: Num;
  held_calls_needed: Num;
  installs: Num;
  missing: string[];
} & Record<RevenueKey, Num> &
  Record<CostKey, Num>;

export interface ScenarioResult {
  calc_version: string;
  months: MonthResult[];
  totals: Omit<MonthResult, "period" | "operating_margin" | "exit_mrr" | "missing"> & {
    operating_margin: Num;
    exit_mrr: Num;
    exit_arr: Num;
    missing: string[];
  };
  warnings: string[];
}

// ---------------------------------------------------------------- helpers

type D = Decimal | null;

const d = (v: Num | undefined): D =>
  v === null || v === undefined || Number.isNaN(v) ? null : new Decimal(v);

function mul(...xs: D[]): D {
  if (xs.some((x) => x === null)) return null;
  return (xs as Decimal[]).reduce((a, b) => a.mul(b), new Decimal(1));
}
function add(...xs: D[]): D {
  if (xs.some((x) => x === null)) return null;
  return (xs as Decimal[]).reduce((a, b) => a.add(b), new Decimal(0));
}
function sub(a: D, b: D): D {
  return a === null || b === null ? null : a.sub(b);
}
function div(a: D, b: D): D {
  if (a === null || b === null || b.isZero()) return null;
  return a.div(b);
}
/** Exact value → number with cent precision (the stored/serialized form). */
export function toCents(x: D): Num {
  return x === null ? null : x.toDecimalPlaces(2).toNumber();
}
function ratio(x: D): Num {
  return x === null ? null : x.toDecimalPlaces(6).toNumber();
}

// ---------------------------------------------------------------- core

/**
 * Compute a monthly operating projection. Cash-basis contribution model:
 * planned invoices are collected in the month they are billed (Q1 baseline
 * convention). This is a PLAN, never an actual.
 */
export function computeScenario(input: ScenarioInput): ScenarioResult {
  const a = input.assumptions;
  const warnings: string[] = [];

  const isaacUnitUsd = div(d(a.isaac_per_install_cad), d(a.fx_cad_per_usd));

  const months: MonthResult[] = input.months.map((m) => {
    const missing: string[] = [];
    const need = (label: string, v: Num) => {
      if (v === null || v === undefined) missing.push(label);
      return d(v);
    };

    const acqInstalls = need("acquisition_installs", m.acquisition_installs);
    const recInstalls = need("recruiting_installs", m.recruiting_installs);
    const acqCoach = need("active_acquisition_coaching", m.active_acquisition_coaching);
    const recCoach = need("active_recruiting_coaching", m.active_recruiting_coaching);
    const seo = need("active_seo_accounts", m.active_seo_accounts);
    const partnerSales = need("partner_acquisition_sales_included", m.partner_acquisition_sales_included);

    const acquisition_revenue = mul(acqInstalls, need("acquisition_price_usd", a.acquisition_price_usd));
    const recruiting_revenue = mul(recInstalls, need("recruiting_price_usd", a.recruiting_price_usd));
    const acquisition_coaching_revenue = mul(acqCoach, need("acquisition_coaching_price_usd", a.acquisition_coaching_price_usd));
    const recruiting_coaching_revenue = mul(recCoach, need("recruiting_coaching_price_usd", a.recruiting_coaching_price_usd));
    const seo_revenue = mul(seo, need("seo_price_usd", a.seo_price_usd));

    const gross = add(acquisition_revenue, recruiting_revenue, acquisition_coaching_revenue, recruiting_coaching_revenue, seo_revenue);
    const exitMrr = add(acquisition_coaching_revenue, recruiting_coaching_revenue, seo_revenue);

    const ads = add(need("acquisition_ads_usd", m.acquisition_ads_usd), need("recruiting_ads_usd", m.recruiting_ads_usd));
    if (isaacUnitUsd === null) missing.push("isaac_unit_cost (per-install CAD / FX)");
    const isaacInstalls = a.isaac_fee_applies_to_recruiting ? add(acqInstalls, recInstalls) : acqInstalls;
    const isaac_direct = mul(isaacInstalls, isaacUnitUsd);
    const acquisition_coaching_fulfilment = mul(acqCoach, need("acquisition_coaching_direct_cost_usd", a.acquisition_coaching_direct_cost_usd));
    const recruiting_coaching_fulfilment = mul(recCoach, need("recruiting_coaching_direct_cost_usd", a.recruiting_coaching_direct_cost_usd));
    const seo_fulfilment = mul(seo, need("seo_direct_cost_usd", a.seo_direct_cost_usd));
    // Closer commission on collected implementation revenue (incl. partner-sourced).
    const closer_commissions = mul(add(acquisition_revenue, recruiting_revenue), need("closer_commission_rate", a.closer_commission_rate));
    // Co-sell partner commission on full-price partner-sourced Acquisition sales.
    const partner_commissions = mul(partnerSales, d(a.acquisition_price_usd), need("partner_commission_rate", a.partner_commission_rate));
    const fixed_overhead = need("fixed_overhead_usd", m.fixed_overhead_usd);
    const extra_tools = need("incremental_tools_usd", m.incremental_tools_usd);
    const sdr_pilot = need("sdr_pilot_usd", m.sdr_pilot_usd);
    const event = need("event_budget_usd", m.event_budget_usd);

    const costs = add(ads, isaac_direct, acquisition_coaching_fulfilment, recruiting_coaching_fulfilment, seo_fulfilment, closer_commissions, partner_commissions, fixed_overhead, extra_tools, sdr_pilot, event);
    const profit = sub(gross, costs);
    const installs = add(acqInstalls, recInstalls);
    const closeRate = d(a.held_call_close_rate);

    return {
      period: m.period,
      acquisition_revenue: toCents(acquisition_revenue),
      recruiting_revenue: toCents(recruiting_revenue),
      acquisition_coaching_revenue: toCents(acquisition_coaching_revenue),
      recruiting_coaching_revenue: toCents(recruiting_coaching_revenue),
      seo_revenue: toCents(seo_revenue),
      gross_collections: toCents(gross),
      exit_mrr: toCents(exitMrr),
      ads: toCents(ads),
      isaac_direct: toCents(isaac_direct),
      acquisition_coaching_fulfilment: toCents(acquisition_coaching_fulfilment),
      recruiting_coaching_fulfilment: toCents(recruiting_coaching_fulfilment),
      seo_fulfilment: toCents(seo_fulfilment),
      closer_commissions: toCents(closer_commissions),
      partner_commissions: toCents(partner_commissions),
      fixed_overhead: toCents(fixed_overhead),
      extra_tools: toCents(extra_tools),
      sdr_pilot: toCents(sdr_pilot),
      event: toCents(event),
      total_operating_costs: toCents(costs),
      operating_profit: toCents(profit),
      operating_margin: ratio(div(profit, gross)),
      operating_profit_cad: toCents(mul(profit, d(a.fx_cad_per_usd))),
      installs: toCents(installs),
      held_calls_needed: closeRate === null || installs === null || closeRate.isZero() ? null : installs.div(closeRate).ceil().toNumber(),
      missing: [...new Set(missing)],
      // keep exact values for totals
      ...{ __exact: { gross, costs, profit, exitMrr } },
    } as MonthResult;
  });

  // Totals summed from exact values, never from rounded cents.
  const sumKey = (k: keyof MonthResult): Num => {
    let acc: D = new Decimal(0);
    for (const mr of months) acc = add(acc, d(mr[k] as Num));
    return toCents(acc);
  };
  type Exact = { gross: D; costs: D; profit: D; exitMrr: D };
  const exact = months.map((mr) => (mr as unknown as { __exact: Exact }).__exact);
  const totGross = add(...exact.map((e) => e.gross));
  const totCosts = add(...exact.map((e) => e.costs));
  const totProfit = add(...exact.map((e) => e.profit));
  const lastMrr = exact.length ? exact[exact.length - 1].exitMrr : null;
  for (const mr of months) delete (mr as unknown as { __exact?: Exact }).__exact;

  const totals = {
    acquisition_revenue: sumKey("acquisition_revenue"),
    recruiting_revenue: sumKey("recruiting_revenue"),
    acquisition_coaching_revenue: sumKey("acquisition_coaching_revenue"),
    recruiting_coaching_revenue: sumKey("recruiting_coaching_revenue"),
    seo_revenue: sumKey("seo_revenue"),
    ads: sumKey("ads"),
    isaac_direct: sumKey("isaac_direct"),
    acquisition_coaching_fulfilment: sumKey("acquisition_coaching_fulfilment"),
    recruiting_coaching_fulfilment: sumKey("recruiting_coaching_fulfilment"),
    seo_fulfilment: sumKey("seo_fulfilment"),
    closer_commissions: sumKey("closer_commissions"),
    partner_commissions: sumKey("partner_commissions"),
    fixed_overhead: sumKey("fixed_overhead"),
    extra_tools: sumKey("extra_tools"),
    sdr_pilot: sumKey("sdr_pilot"),
    event: sumKey("event"),
    gross_collections: toCents(totGross),
    total_operating_costs: toCents(totCosts),
    operating_profit: toCents(totProfit),
    operating_margin: ratio(div(totProfit, totGross)),
    operating_profit_cad: toCents(mul(totProfit, d(a.fx_cad_per_usd))),
    installs: sumKey("installs"),
    held_calls_needed: sumKey("held_calls_needed"),
    exit_mrr: toCents(lastMrr),
    exit_arr: toCents(mul(lastMrr, new Decimal(12))),
    missing: [...new Set(months.flatMap((m) => m.missing))],
  };

  if (totals.missing.length) {
    warnings.push(`Profit cannot be stated exactly: unknown inputs (${totals.missing.join(", ")}). Unknown is not zero.`);
  }
  if (a.fx_cad_per_usd !== null) warnings.push(`FX is a planning rate (US$1 = C$${a.fx_cad_per_usd}), not live FX.`);

  return { calc_version: CALC_VERSION, months, totals, warnings };
}

// ---------------------------------------------------------------- MRR from contracts

export type BillingInterval = "monthly" | "annual" | "weekly";

export interface ContractLine {
  id: string;
  customer_id: string;
  amount_usd: number; // per billing interval
  quantity: number;
  interval: BillingInterval;
  start_date: string; // YYYY-MM-DD inclusive
  end_date: string | null; // effective cancellation date (exclusive) or null
  status: "active" | "paused" | "cancelled";
}

/** Normalized MRR of a line, per formula registry. */
export function lineMrr(line: ContractLine): Decimal {
  const base = new Decimal(line.amount_usd).mul(line.quantity);
  if (line.interval === "monthly") return base;
  if (line.interval === "annual") return base.div(12);
  return base.mul(52).div(12); // weekly, only for explicitly contracted cadence
}

/** Recurring MRR as of a date: active lines whose effective window covers the date. */
export function mrrAsOf(lines: ContractLine[], asOf: string): number {
  let total = new Decimal(0);
  for (const l of lines) {
    if (l.status === "paused") continue;
    if (l.start_date > asOf) continue;
    if (l.end_date !== null && l.end_date <= asOf) continue;
    total = total.add(lineMrr(l));
  }
  return total.toDecimalPlaces(2).toNumber();
}

/** Cash billed in a given month (YYYY-MM): annual lines bill in full once per year. */
export function cashBilledInMonth(lines: ContractLine[], period: string): number {
  let total = new Decimal(0);
  for (const l of lines) {
    const startPeriod = l.start_date.slice(0, 7);
    if (startPeriod > period) continue;
    if (l.status === "paused") continue;
    if (l.end_date !== null && l.end_date <= `${period}-01`) continue;
    const base = new Decimal(l.amount_usd).mul(l.quantity);
    if (l.interval === "monthly") total = total.add(base);
    else if (l.interval === "annual") {
      const monthsSince = monthDiff(startPeriod, period);
      if (monthsSince % 12 === 0) total = total.add(base);
    } else total = total.add(base.mul(52).div(12));
  }
  return total.toDecimalPlaces(2).toNumber();
}

export function monthDiff(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}

/** MRR bridge between two dates using contract changes, never inferred cash. */
export function mrrBridge(lines: ContractLine[], opening: string, closing: string) {
  const byCustomer = (date: string) => {
    const map = new Map<string, Decimal>();
    for (const l of lines) {
      if (l.status === "paused") continue;
      if (l.start_date > date) continue;
      if (l.end_date !== null && l.end_date <= date) continue;
      map.set(l.customer_id, (map.get(l.customer_id) ?? new Decimal(0)).add(lineMrr(l)));
    }
    return map;
  };
  const o = byCustomer(opening);
  const c = byCustomer(closing);
  let newMrr = new Decimal(0), expansion = new Decimal(0), contraction = new Decimal(0), churn = new Decimal(0);
  for (const [cust, cv] of c) {
    const ov = o.get(cust);
    if (!ov) newMrr = newMrr.add(cv);
    else if (cv.gt(ov)) expansion = expansion.add(cv.sub(ov));
    else if (cv.lt(ov)) contraction = contraction.add(ov.sub(cv));
  }
  for (const [cust, ov] of o) if (!c.has(cust)) churn = churn.add(ov);
  const sum = (m: Map<string, Decimal>) => [...m.values()].reduce((a, b) => a.add(b), new Decimal(0));
  const n = (x: Decimal) => x.toDecimalPlaces(2).toNumber();
  return {
    opening_mrr: n(sum(o)),
    new: n(newMrr),
    expansion: n(expansion),
    contraction: n(contraction),
    churn: n(churn),
    closing_mrr: n(sum(c)),
  };
}

// ---------------------------------------------------------------- partners

export type PartnerModel = "co_sell" | "bulk";

export interface PartnerSale {
  sale_id: string;
  model: PartnerModel;
  net_collected_usd: number; // after approved refunds/credits
  refunded_usd?: number;
}

/**
 * Partner commission: co-sell earns rate × net collected; bulk seats are a
 * discounted price and can never also earn a commission (no stacking).
 */
export function partnerCommission(sale: PartnerSale, rate: number) {
  if (sale.model === "bulk") {
    return { commission: 0, adjustment: 0, rule: "bulk seats never earn an affiliate payout" };
  }
  const gross = new Decimal(sale.net_collected_usd).add(sale.refunded_usd ?? 0).mul(rate);
  const adjustment = new Decimal(sale.refunded_usd ?? 0).mul(rate).neg();
  return {
    commission: gross.add(adjustment).toDecimalPlaces(2).toNumber(),
    adjustment: adjustment.toDecimalPlaces(2).toNumber(),
    rule: "co-sell rate × net collected; refunds create a negative adjustment requiring approval",
  };
}

// ---------------------------------------------------------------- unit economics & gates

/** Paid CAC; undefined (null) when there are no paid-attributed paying customers. */
export function paidCac(paidSpendUsd: Num, paidAttributedNewCustomers: Num): Num {
  if (paidSpendUsd === null || paidAttributedNewCustomers === null) return null;
  if (paidAttributedNewCustomers <= 0) return null;
  return toCents(new Decimal(paidSpendUsd).div(paidAttributedNewCustomers));
}

export interface SpendGateInput {
  paid_spend_usd: Num;
  paid_attributed_customers: Num;
  weeks_positive_contribution: Num;
  cac_ceiling_usd: Num;
  data_is_stale: boolean;
}

/** Budget-increase gate (02 plan §Hiring and spend gates). Never auto-passes on unknowns. */
export function spendGate(g: SpendGateInput) {
  const reasons: string[] = [];
  const cac = paidCac(g.paid_spend_usd, g.paid_attributed_customers);
  if (g.data_is_stale) reasons.push("Data is stale. No budget increase on stale data.");
  if (cac === null) reasons.push("Paid CAC is undefined (no paid-attributed paying customers). Pending review.");
  else if (g.cac_ceiling_usd === null) reasons.push("CAC ceiling unknown.");
  else if (cac > g.cac_ceiling_usd) reasons.push(`Paid CAC $${cac} exceeds ceiling $${g.cac_ceiling_usd}.`);
  if (g.weeks_positive_contribution === null || g.weeks_positive_contribution < 4)
    reasons.push("Needs 4 weeks of positive contribution after paid CAC and direct delivery.");
  return { pass: reasons.length === 0, cac, reasons };
}

/** Cash runway in months; undefined when not burning. Reserve is not an expense. */
export function cashRunway(availableCashUsd: Num, monthlyNetBurnUsd: Num): Num {
  if (availableCashUsd === null || monthlyNetBurnUsd === null) return null;
  if (monthlyNetBurnUsd <= 0) return null;
  return ratio(new Decimal(availableCashUsd).div(monthlyNetBurnUsd));
}

/** Observed LTV example helper: initial + months × recurring. */
export function simpleLtv(initial: number, recurringMonths: number, recurring: number, extraMonths = 0, extra = 0) {
  return new Decimal(initial).add(new Decimal(recurringMonths).mul(recurring)).add(new Decimal(extraMonths).mul(extra)).toNumber();
}

/** Extend a scenario to N months by repeating the last month's drivers (editable afterwards). */
export function extendMonths(months: MonthDrivers[], total: number): MonthDrivers[] {
  if (!months.length) return months;
  const out = [...months];
  while (out.length < total) {
    const last = out[out.length - 1];
    const [y, m] = last.period.split("-").map(Number);
    const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
    out.push({ ...last, period: next });
  }
  return out.slice(0, Math.max(total, 1));
}

/** Scale volume drivers (installs, active accounts, partner sales) by a factor; costs stay. */
export function scaleVolume(months: MonthDrivers[], factor: number): MonthDrivers[] {
  const s = (v: Num) => (v === null ? null : Math.round(v * factor));
  return months.map((m) => ({
    ...m,
    acquisition_installs: s(m.acquisition_installs),
    recruiting_installs: s(m.recruiting_installs),
    active_acquisition_coaching: s(m.active_acquisition_coaching),
    active_recruiting_coaching: s(m.active_recruiting_coaching),
    active_seo_accounts: s(m.active_seo_accounts),
    partner_acquisition_sales_included: s(m.partner_acquisition_sales_included),
  }));
}
