# PULSE HQ | Finance, KPI & Projection Engine
Founders only for detailed P&L, wages, compensation, cash, balance, tax and forecasts. Shared departments get only approved, scoped operational KPIs. Version 0.1; Dec 18 2026.

## 1. Q1 baseline (USD)
These inputs reproduce the existing roadmap and financial discussion. They are a planning case, not actual financial records. January–March 2027; use USD reporting and preserve CAD source amounts and transaction-specific conversion.

| Driver | Jan | Feb | Mar |
|---|---:|---:|---:|
| Acquisition installs | 8 | 12 | 16 |
| Recruiting installs | 2 | 3 | 4 |
| Active paid Acquisition coaching end of month | 0 | 5 | 12 |
| Active paid Recruiting coaching end of month | 0 | 1 | 3 |
| Active paid SEO/AEO accounts end of month | 2 | 5 | 8 |
| Acquisition media | 4,000 | 5,500 | 7,000 |
| Recruiting media | 1,000 | 2,000 | 3,000 |
| Partner-sourced Acquisition sales included in installs | 0 | 2 | 4 |
| Incremental tools | 500 | 500 | 500 |
| Fixed overhead (placeholder) | 3,000 | 3,000 | 3,000 |
| SDR pilot (conditional) | 0 | 0 | 5,300 |
| Event (conditional) | 0 | 0 | 2,000 |

**Versioned assumptions:** Acquisition $3,500; Recruiting $4,000; recurring $500 / $997 / $1,497; Isaac C$500 per implementation (confirmed acquisition compensation; applying to recruiting is assumed); FX US$1=C$1.40 (planning rate, not live FX); direct recurring fulfilment $100/member, $200/recruiting member, $500/SEO account; 10% closer commission on collected implementation revenue (unconfirmed); 20% program-sales partner commission on full-price partner-sourced Acquisition sales (proposed; no path combining bulk discount and commission). In this baseline all partner sales also receive the closer commission, so partner costs are incremental. $10k cash reserve is a cash allocation, not P&L expense. $500 recurring tools is additional to fixed overhead; ensure real subscriptions are not included twice. SDR pilot includes incremental incentive/tools; do not count the same vendor line twice. No Conquer, LendMate, website or standalone LendRank income in base case. No refunds, material churn, taxes or owner distributions; update with actuals. Cash collections assume all planned invoices are paid in the same month, with new SEO accounts billed a full month and coaching begins after initial 30-day implementation.

## 2. Reconciled baseline
| USD | Jan | Feb | Mar | Q1 |
|---|---:|---:|---:|---:|
| Acquisition revenue | 28,000 | 42,000 | 56,000 | 126,000 |
| Recruiting revenue | 8,000 | 12,000 | 16,000 | 36,000 |
| Acquisition coaching | 0 | 2,500 | 6,000 | 8,500 |
| Recruiting coaching | 0 | 997 | 2,991 | 3,988 |
| SEO/AEO recurring | 2,994 | 7,485 | 11,976 | 22,455 |
| Gross collections | 38,994 | 64,982 | 92,967 | 196,943 |
| Exit MRR (not summed) | 2,994 | 10,982 | 20,967 | 20,967 |
| Ads | 5,000 | 7,500 | 10,000 | 22,500 |
| Isaac direct costs (rounded display) | 3,571 | 5,357 | 7,143 | 16,071 |
| Acquisition coaching fulfilment | 0 | 500 | 1,200 | 1,700 |
| Recruiting coaching fulfilment | 0 | 200 | 600 | 800 |
| SEO fulfilment | 1,000 | 2,500 | 4,000 | 7,500 |
| Closer commissions | 3,600 | 5,400 | 7,200 | 16,200 |
| Partner commissions | 0 | 1,400 | 2,800 | 4,200 |
| Fixed overhead | 3,000 | 3,000 | 3,000 | 9,000 |
| Extra tools | 500 | 500 | 500 | 1,500 |
| SDR pilot | 0 | 0 | 5,300 | 5,300 |
| Event | 0 | 0 | 2,000 | 2,000 |
| Total operating costs | 16,671 | 26,357 | 43,743 | 86,771 |
| Projected pre-tax operating profit | 22,323 | 38,625 | 49,224 | 110,172 |
| Operating profit margin | 57.2% | 59.4% | 52.9% | 55.9% |
| Approx. CAD operating profit at planning FX | 31,252 | 54,075 | 68,914 | 154,240 |

Use exact currency decimal precision in calculations and round only presentation; underlying cents can create $1 visible rounding differences. Exit ARR = 20,967 × 12 = 251,604 USD run-rate, not contracted annual revenue or a guarantee.

## 3. Formula registry (shared server-side library)
Use exact Decimal math; money in minor units or DECIMAL with currency; no JS floating-point rounding in postings. Each formula carries units, period, source list and version.
- One-time billed = sum approved invoice line amounts for one-time service versions, net of discounts and credit adjustments, excluding taxes.
- Recurring normalized MRR = sum active recurring contract lines normalized to month; monthly amount × quantity; annual/12; weekly ×52/12 only for explicitly contracted cadence. Exclude one-time, arrears, taxes, consulting, loan production, paused/cancelled beyond effective date and pass-through wages. Delinquent vs active MRR separately visible.
- MRR bridge: opening MRR + new + reactivation + expansion − contraction − churn = closing MRR. Use contract change events, not inferred monthly cash. A plan upgrade closes old version and adds net difference. Reactivation separately classified; a customer cannot be counted twice.
- ARR = current MRR × 12; annual recurring revenue run-rate.
- Billing forecast = sum expected invoices with service start, cadence, proration, discounts, cancellation and refund assumptions. Cash collection forecast = billed × collection rate plus collections of existing receivables; cash receipts do not imply recognized accrual revenue.
- Accrual revenue recognized from QuickBooks/reporting ledger (not invented from cash); forecast tab labels cash collections vs accounting basis separately. Cash-basis operating model in Q1 above assumes billing paid immediately; don't conflate with GAAP financials.
- Direct fulfilment = installation count × per-deal cost (CAD converted to USD) + active contract count × service cost + actual vendor costs only when not already in unit costs. CAD 500 / FX (CAD per USD) = USD unit cost; reverse conversion actual/forecast separately.
- Gross profit = recognized revenue less direct cost; gross margin = gross profit / revenue. For forecast use projected collections labeled contribution basis.
- Operating profit = revenue − direct delivery − sales commissions − partner commissions − paid media − payroll/overhead − approved incremental costs. Before tax and owner distributions. Profit is not cash balance.
- Partner commission = eligible, attributable net collected B2B program sales × approved rate; use only co-sell OR wholesale price, never both. Separate payable status from cash disbursement. Refund clawback as signed terms. No mortgage referral compensation in model.
- CAC paid = paid spend for matched campaign/source and attribution window / paid-attributed new paying customers. Undefined when no paid-attributed payable customers; do not divide all sales into paid cost.
- Blended CAC = approved acquisition cost across sources / unique new customers. Specify whether commissions included. ROAS = attributed collected/recognized sales / spend using labeled basis and window, do not use whole-company revenue.
- Webinar conversion = booked appointments / unique registered attendees (and separately attendees / regs); held/ booked; closed / held; include dedupe and event/cohort IDs. 25% held-call close assumption implies 40/60/80 calls for 10/15/20 installs.
- LTV observed cohort = cumulative net revenue per acquired customer over defined horizon. Gross-profit LTV = cohort revenue less direct costs/customer count; do not claim historical lifetime from forecast. Example 12-month MLO $17,982 = 3,500 + 11×500 + 6×1,497. Brokerage $14,967 = 4,000 + 11×997; additional agent sales separate.
- Retention = renewing eligible contracts / contracts eligible for renewal. Logo churn = lost active customers / opening active customers. Net revenue retention = (opening MRR − churn − contraction + expansion) / opening MRR; excludes new acquisition. Undefined when denominator zero.
- Budget pacing = actual spend / planned ceiling and progress vs elapsed calendar days; use ad-account timezone and local reporting period; display fresh/stale indicator.
- Cash runway = available cash / modeled net monthly burn only if burn >0, otherwise report undefined/not burning. Reserve cash is not an expense.

## 4. Forecast UX
Founder-only scenario Builder: Base (roadmap), Downside, Upside and custom named version. Edit volume by channel, close rate, booked/held calls, price version, retention/activation lag, churn, refunds, collections, recurring cost, commission, FX, ads, staffing, events, overhead, reserve. Use one calculation engine and shared assumption record. Model cohorts by first sale month and activation date, plan vs actual, recurring bridge and month-by-month projections up to 24 months; compare actuals vs plan only as of selected date. Editing a scenario never changes approved budgets or posted actuals. Scenario outputs include gross, direct cost, operating profit, margin, cash receipts/contribution, ending MRR/ARR, CAC/ROAS, break-even, next hiring gate and driver sensitivities. Conquer separate forecast is disabled until authorized; no speculative loan-revenue default.

## 5. Source taxonomy and reconciliation
QuickBooks Online = posted accounting facts, company/realm and category mapped to division with CFO-approved allocation policy. Payment provider / GHL = payment/sales status and contractual details; not additive duplicate revenue. Meta/Google = ad-account delivery, spend, currency and timestamps. Internal = approved budgets, forecasts, contracts, offer versions, tasks, approvals and decisions. If source conflict: show mismatch, don't overwrite or add twice. Allow manual entries only tagged source/manual and reviewer with reason; import CSV preview then confirm. One source ID and entity key, immutable raw observation, mapped facts, reconciliation status. Store last sync, source timestamp and currency. Only finance can approve allocations and close reporting periods. Reopening creates audit event.

## 6. KPI metric owners
| KPI | Owner | Scope |
|---|---|---|
| Paid spend, qualified CAC, ROAS, webinar performance | Isaac | Campaign level, authorized revenue aggregate |
| Calls, show rate, close rate, collected sales | Sammy | Assigned pipelines, sales summary |
| Delivery throughput/time-to-launch, blockers | Isaac + Jervis | Assigned services |
| Renewals, activation, client health, upsell pipeline | Carl | Assigned customers |
| Accounting, cash, margins, payroll, commissions, taxes | Olivia | Founder-only |
| MRR, ARR, forecasts, roadmap progress | Olivia/Mitch | Founders; approved aggregates to team |
| Partner activity, paid agent enrollments, commission payable | Mitch/Olivia | Partner scoped, payout detail founder only |
| Integration freshness, sync incidents | Jervis | Operational metadata, not secret values |
| Events cost/attendance/feedback/opportunities | Olivia | Assigned events, sensitive contract details restricted |

## 7. Acceptance tests
A: Baseline matches all monthly table values to rounding, and Q1 gross collections 196,943 / exit MRR 20,967 / profit ~110,172 / ARR 251,604.
B: change FX from 1.40 to 1.25; Isaac USD expense increases and profits decline; CAD deal fee remains unchanged.
C: change SEO cost to 600; Feb cost increases 500, Mar increases 800. No impact revenue.
D: add annual prepaid contract $12,000 → 1,000 MRR and $12,000 cash in paid month; don't count both as monthly cash.
E: cancel $500 subscription effective next month; MRR decreases at effective date, previous locked actuals unchanged.
F: partner bulk seat $2,800 cannot add affiliate payout; refunds generate approved adjustment.
G: zero attributed paid sales = CAC null, spend gate cannot auto-pass.
H: unknown overhead, missing currency or stale QuickBooks data visibly invalidates exact approved profit; do not silently assume zero.
I: non-founder API request to private P&L, exported CSV, aggregates capable of reconstructing owner profits or salary, and AI query must be rejected server-side.
J: duplicate payment webhook same external ID posts once; reconciliation detects mismatch.
