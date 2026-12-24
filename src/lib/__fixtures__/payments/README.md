# Synthetic payment fixtures (not real data, not real formats)

Everything here is made up for tests. No row came from Stripe, Whop or PULSE.

- `synthetic-reconciliation.json`: PULSE customers, sales, recorded payments and provider
  payments in the matching engine's own shape (not a provider format).
- `stripe-layout-unverified-SYNTHETIC.csv`: rows in the Stripe payments-export layout that
  `reconcile-csv.ts` declares. That layout is **unverified**: it was written from Stripe's
  documentation, not checked against a real export. Most rows are deliberately malformed to
  show they go to review.
- `unknown-format-whop-like-SYNTHETIC.csv`: a made-up Whop-looking layout. Whop's real export
  columns are unknown here, so this file must be **rejected**. It is a negative example, not
  a description of Whop's format.
- `tax-report-like-SYNTHETIC.csv`: a made-up tax-report layout with one row per sale *and* tax
  jurisdiction (so one sale appears twice). It must be **rejected**: tax rows are never payments.
  Its column names are invented, not Whop's.
