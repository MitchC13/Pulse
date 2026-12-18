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

Mitch and Olivia are active. Isaac, Jervis, Sammy and Carl have no login yet (none of them use KeyOps). For each person:

1. **PULSE, People:** open their card, choose **Invite…**, enter their work email and role, and record it (founder, two-step sign-in).
2. **Supabase, Authentication, Users, Add user, Create new user:** the same email, any long password you don't share, and tick **Auto Confirm User**. Don't use "Send invitation": that email points at the shared project's main site address, which may be KeyOps.
3. **Send them** https://pulse-taupe-three.vercel.app/reset-password. They enter their email, open the link, and choose their own password. On first sign-in PULSE links them to their card and role.

Before step 3, check once in Supabase (Authentication, URL Configuration, Redirect URLs) that `https://pulse-taupe-three.vercel.app/**` is listed. Adding it doesn't change KeyOps. If it's missing, the email link lands on the main site address instead of PULSE.

Supabase's built-in email sends only a few messages an hour. If a link doesn't arrive, wait and try again, or use the custom email sender KeyOps may already have set up.
