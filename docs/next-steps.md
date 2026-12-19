# PULSE HQ: parked work (pick up next)

Last updated 2026-12-19. Things that are built and waiting on the founders, in the order to do them.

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

## 3. First Meta Ads export

The Meta Ads page is live (Marketing, then **Meta Ads**; founders and Isaac only). It's empty until the first export is uploaded.

1. **Ads Manager:** Campaigns tab, pick the date range, **Breakdown → By time → Day**.
2. Columns: Campaign name and Amount spent are required. Add Campaign ID, Impressions, Link clicks and Leads if you can.
3. **Reports → Export table data → .csv**.
4. In PULSE: **Upload an export**, then **Check against PULSE** (saves nothing), then **Import**.
5. New campaigns arrive as Draft with no budget. Approve a budget on each campaign page so the "spending without an approved budget" warning clears.

You can also send the file to Claude in a session to check it first. It is never committed to GitHub.

## 4. Smaller open decisions

- **GitHub repository is public.** Make it private on GitHub (Settings, General, Danger Zone, Change visibility) whenever you're ready; Vercel keeps deploying.
- **Q1-031 (partner pilot attribution) was moved to the team.** Re-running the same data-pack import would mark it founder-only again; move it back by hand afterwards if that happens.
