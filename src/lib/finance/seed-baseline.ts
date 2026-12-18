import type { Assumptions, MonthDrivers } from "./engine";

/**
 * Q1 2027 base case from 05-PULSE-Seed.json + 03 Finance doc.
 * PLAN data (provisional), not actuals. Prices come from the offer catalog
 * proposed versions effective 2027-01-01.
 */
export const BASE_ASSUMPTIONS: Assumptions = {
  acquisition_price_usd: 3500,
  recruiting_price_usd: 4000,
  acquisition_coaching_price_usd: 500,
  recruiting_coaching_price_usd: 997,
  seo_price_usd: 1497,
  fx_cad_per_usd: 1.4,
  isaac_per_install_cad: 500,
  isaac_fee_applies_to_recruiting: true,
  acquisition_coaching_direct_cost_usd: 100,
  recruiting_coaching_direct_cost_usd: 200,
  seo_direct_cost_usd: 500,
  closer_commission_rate: 0.1,
  partner_commission_rate: 0.2,
  partner_bulk_price_usd: 2800,
  cash_reserve_usd: 10000,
  paid_cac_ceiling_usd: 1000,
  seo_min_gross_margin: 0.6,
  held_call_close_rate: 0.25,
  coaching_delay_days: 30,
};

export const BASE_MONTHS: MonthDrivers[] = [
  { period: "2027-01", acquisition_installs: 8, recruiting_installs: 2, active_acquisition_coaching: 0, active_recruiting_coaching: 0, active_seo_accounts: 2, partner_acquisition_sales_included: 0, acquisition_ads_usd: 4000, recruiting_ads_usd: 1000, fixed_overhead_usd: 3000, incremental_tools_usd: 500, sdr_pilot_usd: 0, event_budget_usd: 0 },
  { period: "2027-02", acquisition_installs: 12, recruiting_installs: 3, active_acquisition_coaching: 5, active_recruiting_coaching: 1, active_seo_accounts: 5, partner_acquisition_sales_included: 2, acquisition_ads_usd: 5500, recruiting_ads_usd: 2000, fixed_overhead_usd: 3000, incremental_tools_usd: 500, sdr_pilot_usd: 0, event_budget_usd: 0 },
  { period: "2027-03", acquisition_installs: 16, recruiting_installs: 4, active_acquisition_coaching: 12, active_recruiting_coaching: 3, active_seo_accounts: 8, partner_acquisition_sales_included: 4, acquisition_ads_usd: 7000, recruiting_ads_usd: 3000, fixed_overhead_usd: 3000, incremental_tools_usd: 500, sdr_pilot_usd: 5300, event_budget_usd: 2000 },
];

/** Values from the reconciled baseline table (03 §2) used as acceptance fixtures. */
export const EXPECTED_BASELINE = {
  gross: [38994, 64982, 92967],
  exit_mrr: [2994, 10982, 20967],
  costs_rounded: [16671, 26357, 43743],
  profit_rounded: [22323, 38625, 49224],
  margin_pct: [57.2, 59.4, 52.9],
  cad_profit_rounded: [31252, 54075, 68914],
  q1: { gross: 196943, costs_rounded: 86771, profit_rounded: 110172, margin_pct: 55.9, arr: 251604, cad_profit_rounded: 154240 },
};
