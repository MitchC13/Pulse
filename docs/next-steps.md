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

## 4. Obsidian notes: saving is written, switched off, waiting for approval

**Tech & Integrations → Integrations → Obsidian notes** (founders, two-step sign-in) lets you choose individual `.md` notes, see exactly what would be sent (title, size, properties, tags, links, the full text) and confirm that exact set. It is one-way and by hand. PULSE never opens the vault, can't pick a folder, never syncs in the background and is labelled **Not connected**. Notes that look like they hold passwords, keys, card or bank numbers, or SIN/SSN are blocked (a safety net, not a guarantee).

**Saving is built but switched off** (`OBSIDIAN_SAVING_ENABLED` and `OBSIDIAN_SAVED_NOTES_ENABLED` in `src/lib/obsidian-save.ts`, both `false`). It uses the safest defaults; change any you disagree with before it's switched on:

1. **Where notes go:** a standalone notes table in PULSE's own database (`pulse_obsidian_notes`), not attached to projects or customers.
2. **Who can read them:** founders signed in with two-factor only, enforced by the database (row-level security) as well as the page. Nobody can write to the table directly.
3. **Same name again:** names match ignoring letter case and accent encoding. Same name and same text: "already saved", nothing written. Same name, different text: the whole upload is refused; remove the old note first. Nothing is ever overwritten.
4. **Removing:** any founder (two-factor) can remove a note on **Saved notes**; its text is wiped at once. The name, a fingerprint of the text, who saved and who removed it, and when, are kept.
5. **What notes may contain:** the automatic block list only. Borrower or customer names are not refused automatically.

To switch it on: review and apply `supabase/migrations/20261221000100_pulse_obsidian_notes.sql` (not applied; needs Postgres 13+), check that a non-founder and a founder without two-factor can't read or save, then set both switches to `true` and deploy.

## 5. Payment check (Stripe and Whop): preview only

**Finance → Payment check (preview)** (founders) runs on a synthetic sample. Every result is a proposal; nothing is marked paid, nothing is written, and "no match found" never means unpaid. Real Stripe or Whop files are refused without being opened, and PULSE's own records aren't compared, until:

1. A real export layout is checked column by column (Stripe exports follow the filters and columns chosen; Whop's tax report has one row per sale *and* tax region, and is never treated as payments).
2. A founder confirms the complete, verified list of Stripe and Whop accounts for each business, and which are live.
3. PULSE can load its collections as one consistent set (today's capped page loads can't prove that).

## 6. GHL and Slack: offline only

**GHL** has no connection. The matching rules are tested on synthetic data, and every proposal is withheld until PULSE can read its own customers, emails and deals as one consistent snapshot across every business (a database function returning all of it in one transaction, with a revision number). Before going live: a sub-account (location) token with `contacts.readonly` and `opportunities.readonly` only, a founder-verified map of each sub-account to its business, and the paging limit (page × limit up to 10,000, then `searchAfter`) handled.

**Slack** has no token, channel or sender, and sending is switched off. The approval shown on **Tech → Slack alerts** is a preview only. Going live needs: a bot with `chat:write` only (not `chat:write.public`), invited to one chosen channel, a founder approval recorded on PULSE's server (scoped to that channel, those events and that message format, revocable, checked at send time), PULSE's verified web address for links, and one message per second at most.

## 7. Smaller open decisions

- **GitHub repository is public.** Make it private on GitHub (Settings, General, Danger Zone, Change visibility) whenever you're ready; Vercel keeps deploying.
- **Q1-031 (partner pilot attribution) was moved to the team.** Re-running the same data-pack import would mark it founder-only again; move it back by hand afterwards if that happens.
