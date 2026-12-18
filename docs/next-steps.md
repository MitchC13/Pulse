# PULSE HQ: parked work (pick up next)

Last updated 2026-12-18. Things that are built and waiting on the founders, in the order to do them.

## 1. Import past customers and what they bought

The import screen is live (Customers, then **Import past purchases**; founders only, two-step sign-in required). It waits on the files.

1. **Stripe:** Payments, then Export, with all columns and all time. A Subscriptions export is optional.
2. **QuickBooks:** Reports, then Sales by Customer Detail, with all dates, saved as CSV.
3. Import Stripe first, then QuickBooks. QuickBooks lines that match a Stripe payment (same customer, day, amount and currency) are flagged as possible duplicates and are not counted twice.
4. Old products that match no current offer can only be skipped for now. To keep them, a founder first approves an "older product" offer in Offers.
5. Payments are confirmed by the founder at import and count as ACTUAL collected revenue in Finance. Forecasts stay PLAN.
6. Customers still being onboarded get an onboarding checklist when their status is set to "Onboarding" in the review step.

You can also send the files to Claude in a session to check them before importing.

## 2. Invite the team

Invites need each person's email, including Olivia's PULSE email. A founder adds them in People. Nobody is invited automatically.
