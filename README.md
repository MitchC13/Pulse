# PULSE HQ

The internal operating system for The Lending Den, the Agency and Conquer: one place for the roadmap, everyone's work, the offer catalog and price approvals, and the founders' financial plan.

This is **Phase 0–1** of the build brief (`docs/kit/04-PULSE-HQ-Master-Build-Brief.md`), plus the manual-entry versions of the Phase 2 areas. **Start with [`docs/PULSE-overview.md`](docs/PULSE-overview.md)** for the full platform overview.

## What works today

| Area | What it does |
|---|---|
| **Sign-in** | Email + password. Founders must use an authenticator app (TOTP). Access is invite-only. A login without a PULSE invite sees nothing. |
| **Home** | Your next actions, what you're waiting on, who's waiting on you, blockers, milestone progress and your Q1 targets (marked PLAN; actuals show as *Unknown* until sources connect). |
| **My Work** | List or board view, filters, search, and create tasks. |
| **Task page** | Start / done (evidence required) / blocked (reason required) / reopen / cancel. Also: edit fields, founders reassign, dependencies with cycle protection, comments, and full change history. |
| **Roadmap** | Q1 timeline by project, milestones computed from required tasks, at-risk flags. Founders can move milestone dates. |
| **Offers** | Catalog by business with dated price versions. Anyone in marketing, sales or founders can propose a price; it goes to approval and never edits a sold or approved version. |
| **Approvals** | Founders approve exactly what they saw (payload hash). Approval applies the change and notifies the requester. |
| **Ecosystem** | A map of every offer and the routes between them, built from live catalog data. |
| **Finance** (founders) | Q1 base plan, a chart, the monthly P&L, guardrails and compensation. A live scenario editor lets you change any assumption or month, scale volume, extend to 24 months, compare to base, save copies and freeze snapshots. |
| **People** | Team, workload, invites, and revoking access. |
| **Tech & Integrations** | Every planned connection with its prerequisites. All are disabled; nothing is simulated. |
| **Notifications** | Sent only on real transitions: assigned, unblocked, blocked, approval requested or decided. |
| **Customers, Sales, Marketing, Delivery, Partners, Events, Reports, Settings** | All built. See [`docs/PULSE-overview.md`](docs/PULSE-overview.md) for what each one does. |

## How it's built

- **Next.js 16** (App Router, server components and server actions), **React 19**, **Tailwind 4**, **TypeScript**.
- **Supabase** Postgres + Auth. PULSE runs inside the existing "Pulse" Supabase project, next to KeyOps, without touching it:
  - Every PULSE table is prefixed `pulse_`, and the helper functions live in the `pulse_private` schema.
  - **Row-level security is forced on every table, and access is default-deny.** The rules are enforced in the database, not just the UI:
    - Only founders who passed two-factor can read finance, compensation, invites or snapshots.
    - Only the task owner or a founder can change a task.
    - Only founders can reassign a task.
    - "Done" requires evidence; "Blocked" requires a reason.
    - A task can't start while it has unfinished dependencies.
    - Submitted price versions are immutable.
    - The audit log is append-only.
  - The app uses only the publishable key. **No service-role key exists in the app.**
- **Finance engine** (`src/lib/finance/engine.ts`): exact decimal math. Unknown inputs propagate as unknown, never zero. Versioned as `pulse-fin-1.0.0`.

```
src/app/(app)/        signed-in pages (layout enforces membership + founder MFA)
src/app/(app)/actions.ts   every mutation; each re-checks identity, the DB checks again
src/app/login, auth/  sign-in, two-factor, password reset
src/lib/finance/      projection engine + tests
supabase/migrations/  schema, RLS, seed (idempotent)
supabase/tests/       database acceptance tests (roll back automatically)
docs/kit/             the original business documents
seed/                 the supplied seed JSON
```

## Run it on your Mac

You need Node.js 20 or newer.

```bash
git clone https://github.com/MitchC13/pulse-hq.git
```

```bash
cd pulse-hq && npm install
```

```bash
cp .env.example .env.local
```

Then put the Supabase URL and publishable key in `.env.local` (Supabase dashboard → Project Settings → API).

```bash
npm run dev
```

Open http://localhost:3000.

## Checks

```bash
npx vitest run
```

```bash
npm run lint && npm run build
```

To run the database tests, open `supabase/tests/*.sql`, replace `:mitch` and `:other` with two auth user IDs, and run the file in the Supabase SQL editor. Each file ends by raising `PULSE_TEST_RESULTS {...}`, which rolls back every change.

## Deploying (Vercel)

1. Import the GitHub repo in Vercel.
2. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as environment variables.
3. In Supabase → Authentication → URL Configuration, add `https://<your-vercel-domain>/**` to **Redirect URLs**. Without this, password-reset links go to the KeyOps site URL. Leave the Site URL as KeyOps's.

## Inviting people

A founder opens **People → Invite…** and records the email and role. PULSE does not send email yet. The person signs up with that exact address and confirms it, and on first sign-in they're linked to their profile.

## Not done yet (by design or next)

- **Next build:** manual Customer, Sales, Partner and Delivery records (Phase 1 remainder).
- **Phase 2:** HighLevel import, QuickBooks sandbox reconciliation, read-only Meta reporting, and actuals vs plan.
- **Not in place yet:** email, Slack, digests, file uploads.
- No live integrations, spending, posting or messaging. Each needs a provider connection plus explicit founder approval per action.
