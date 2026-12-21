# PULSE HQ: platform overview

*For people and AI agents who will bring systems and data into PULSE. Last updated December 18, 2026.*

---

## 1. What PULSE is

PULSE HQ is the private internal operating system for Mitch and Olivia's group of companies. It is one place where the team runs the whole organization:

- what we sell
- who we sell it to
- what everyone is working on
- how marketing, partners and events turn into deals
- how deals turn into delivered work and collected money
- how the founders plan the finances

It is **not** a CRM replacement, a customer-facing product or a marketing tool. It doesn't send emails, post content, run ads or move money. It's the HQ: the shared source of truth that ties the work, the offers, the customers and the numbers together, with clear owners and approvals.

Two ideas run through everything:

1. **Everything is connected.** A task belongs to a project and milestone, and can point at an offer, a customer, a deal, a partner, a campaign, an event or a tool. A deal records where it came from. A won deal starts a delivery checklist. A confirmed payment shows up in Finance. Every number in a report can be traced back to the records behind it.
2. **Nothing important changes silently.** Prices, budgets, partner terms and forecasts change only through an approval with an **effective date**. Every change is logged.

| | |
|---|---|
| **Live app** | https://pulse-taupe-three.vercel.app (invitation only) |
| **Code** | GitHub `MitchC13/Pulse`. Pushing to `main` deploys automatically to Vercel. |
| **Database** | The Supabase project shared with KeyOps. PULSE uses only `pulse_`-prefixed tables and the `pulse_private` schema, and never touches KeyOps tables. |
| **Original specification** | `docs/kit/` (business manual, 90-day plan, finance engine, build brief) and `seed/05-PULSE-Seed.json` |

---

## 2. The businesses

| Code | Business | Role in the group |
|---|---|---|
| **TLD** | The Lending Den | The primary growth engine today: Acquisition and Recruiting implementation for mortgage loan officers (MLOs) and brokerages, with coaching, community and events. |
| **AGENCY** | Agency (name to be decided) | Recurring revenue from overlapping customer needs: SEO/AEO, Lending Sites (websites), selective paid ads, and LendRank tooling. |
| **CONQUER** | Conquer Mortgages | Licensed mortgage production and marketing R&D. Canada is active and the US is exploratory. It's measured separately and provides proof and case studies back into TLD. |
| **SHARED** | Shared / Group | Group-wide items such as LendMate (staffing), shared tools and overhead. |

### Offer catalog (proposed defaults from the kit, USD)

| ID | Offer | Price | Notes |
|---|---|---|---|
| TLD-ACQ | Acquisition | $3,500 one-time | Proven core offer: Meta account, campaign, GHL snapshot, CRM, workflows, AI follow-up, scripts, KPI tracking, onboarding |
| TLD-COACH | Acquisition Membership | $500/month | Coaching, labs and community after implementation |
| TLD-EXP | Express | $997 one-time | 60-minute Meta-only launch; credit toward Acquisition if they upgrade within 60 days |
| TLD-REC | Recruiting | $4,000 one-time | For brokerage and team leaders (pilot) |
| TLD-RCOACH | Recruiting Coaching | $997/month | Proposed |
| AG-SEO | SEO/AEO | about $1,497/month | Pilot; scope and margins still to confirm |
| AG-WEB | Lending Sites | from $197/month | Tiered |
| AG-ADS | Paid Ads | To be decided | Selective; not a main revenue driver |
| LR | LendRank | To be decided | Content and Google Business Profile automation; possible upsell |
| LM | LendMate | To be decided | Staffing; selective cross-sell |
| EVT | TLD Events | To be decided | Workshops, masterminds, dinners, conferences |
| CM-CA / CM-US | Conquer Mortgages | Earned production | Only when compliant and earned |

Prices are **versioned**. A new price is a new dated version that a founder approves, and existing sales keep the price they were sold at.

---

## 3. People and roles

Access is **by invitation only** and **default-deny**: a login without a PULSE invite sees nothing. The database itself enforces these rules, not just the screens.

| Person | Role in PULSE | Owns | Can see |
|---|---|---|---|
| **Mitch**, CEO | Founder | Vision, offers, content, the two weekly workshops, strategic partners, events | Everything. Two-step sign-in is required. |
| **Olivia**, COO | Founder | P&L, cash, approvals, contracts, hiring, process, event logistics | Everything. Two-step sign-in is required. |
| **Isaac**, Head of Marketing | Marketing | Paid media, campaigns, creative QA, launches, SEO pilot metrics, cost per acquisition | Campaigns, ad spend and budgets, content, workshops, shared reports. No company finances. |
| **Jervis**, Head of Technology & Systems | Technology | GHL, automations, integrations, data quality, permissions | Tool inventory **including costs**, integrations, shared reports. No company finances. |
| **Sammy**, Sales | Sales | Calls, closing, pipeline, attribution, collected sales | Deals and customers they own or work on, partners, shared reports. |
| **Carl**, Member Success | Member success | Onboarding, renewals, client health, upsells | Assigned customers, delivery, shared reports. |

**Founder-only areas:** Finance, compensation, partner commercial terms and commission, the audit log, deciding approvals, and editing checklist templates.

**Status today:** Mitch and Olivia are active. Isaac, Jervis, Sammy and Carl are set up as profiles but are **not invited yet** (see `docs/next-steps.md`).

---

## 4. Ground rules (apply to every system and dataset brought in)

1. **PLAN vs ACTUAL.** Forecasts and targets are labelled PLAN. Only confirmed facts (like a founder-confirmed payment) count as ACTUAL. They never mix.
2. **Unknown is not zero.** A missing number stays blank or "Unknown". It is never filled with 0.
3. **Approvals with effective dates.** Pricing, budgets, forecasts, responsibilities and partner contracts change only through an approval with a date it takes effect. The approver sees the exact old and new values.
4. **Nothing is assumed complete.** No partner, client, provider connection, legal arrangement or employee invitation counts as done until it really is.
5. **No live connections are faked.** Integrations stay off until they are properly authorized and built. PULSE never shows a fake "connected" status.
6. **No sensitive personal data.** No borrower loan files, SIN/SSN or bank records ever enter PULSE.
7. **No credentials in PULSE.** Passwords, API keys and tokens are never stored in records, notes or seed data.
8. **DEMO data is labelled.** Any sample data says DEMO and is used only for testing.
9. **Every button works or says why it can't.** Disabled controls explain what's missing.

---

## 5. The platform, section by section

The left menu has three groups.

### Workspace

- **Home:** Each person's daily brief. Shows their next actions, what they're waiting on, who's waiting on them, blockers, milestone progress and their Q1 targets (PLAN, with actuals shown as Unknown until a source exists).
- **My Work:** Everyone's tasks in a list or board, with filters and search.
  - A task moves through Planned, In progress, Blocked, Done or Cancelled.
  - **Done requires evidence**, and **Blocked requires a reason**.
  - A task can't start while the tasks it depends on are unfinished, and dependency loops are rejected.
  - Each task has comments and a full change history.
  - A task can link to a project, milestone, offer, customer, deal, partner, campaign, event or tool.
- **Roadmap:** The Q1 timeline by project. Milestones complete automatically from their required tasks, and at-risk items are flagged. The plan has 8 projects:
  - Q1 foundation, finance & close
  - Recruiting launch
  - Workshops, funnels & proof
  - SEO/AEO pilot
  - Membership & renewals
  - Brokerage partner pilot
  - First private event
  - SDR pilot
- **Approvals:** The founders' queue. Each request shows the exact old and new values, the impact and the effective date. Approving applies precisely what was reviewed. If the record changed in the meantime, the approval fails safely instead.
  - Requests cover price versions, campaign and event budgets, and partner terms.
  - Deciding requires founder two-step sign-in.

### Business

- **Ecosystem:** A live map of every offer, which business it belongs to, and the routes customers take between offers (for example Acquisition → Membership → Website → SEO).
- **Offers:** The catalog with dated price versions. Marketing, sales or founders can propose a price change, and a founder approves it. A version that has been sold or approved is never edited.
- **Customers:** Organizations and contacts (MLOs, teams, brokerages), each with an owner. Customers can be imported from a spreadsheet.
  - Each customer shows their deals, purchases (engagements), delivery progress, payments and history.
  - Founders can also **import past purchases and payments** from Stripe, QuickBooks or spreadsheet exports. Payments are confirmed at import, duplicates across sources are detected, and refunds are netted.
- **Sales:** The deal pipeline.
  - Pipelines: Acquisition, Recruiting, Agency, Partner.
  - Stages: New → Workshop → Booked → Held → Won or Lost, with full stage history.
  - Each deal records its **source** (Meta ads, workshop, referral, partner, event and so on) and can be credited to a specific campaign, workshop, partner or event.
  - **Winning a deal** creates the purchase and its onboarding checklist.
  - Sales enters payments, and a founder confirms them. Only confirmed payments count as collected revenue.
- **Marketing:** Three tabs.
  - *Campaigns:* platform, pipeline, owner and the platform's campaign ID. A campaign can't go live until a founder approves its budget. Spend and leads are entered weekly, and PULSE shows pacing against budget, cost per lead and cost per won deal.
  - *Content calendar:* items move Idea → Drafting → In review → Approved → Scheduled → Published. Nothing is scheduled without approval, and editing approved content sends it back to review.
  - *Workshops:* the Tuesday/Thursday series with registered, attended and booked counts, a show-rate funnel and the deals credited to each workshop.
- **Delivery:** Onboarding and fulfilment boards. Each offer has a checklist template (editable in Settings) that becomes owned, dated tasks when a deal is won.
- **Partners:** The brokerage partner program.
  - Each partner has an 8-point fit checklist where unanswered points stay Unknown.
  - It also records the partner's status, pilot dates and contact.
  - Commercial terms (co-sell commission, for example 20% of collected revenue, or bulk pricing) are founders only, versioned, and approved with an effective date. A pilot can't start until terms are approved.
  - Sales are credited to the partner, and founders see the commission owed, calculated from confirmed payments only.
- **Events:** Private events (dinners, masterminds, conferences), each with:
  - a brief and a budget that needs approval; a founder gives the "go" only after the budget is approved
  - a guest list with RSVP status and **follow-up consent**
  - vendors and quotes
  - a 12-step planning checklist dated back from the event day
  - follow-up tasks after the event (only for attendees who agreed to be contacted)
  - a debrief

### Company

- **Finance** (founders only):
  - The Q1 base plan with a monthly P&L, guardrails and compensation.
  - A scenario editor: change any assumption, extend to 24 months, compare against the base plan, save copies and freeze snapshots.
  - Collected revenue (ACTUAL) from confirmed payments, shown separately from the forecast (PLAN).
  - The engine uses exact decimal math and keeps unknowns as unknown.
- **People:** The team, workloads, invites and revoking access. Compensation is founders only.
- **Tech & Integrations:**
  - *Tools:* every tool with its owner, purpose, seats, renewal date, data sensitivity and risk. Costs are dated and visible to founders and Jervis only. A tool's renewal can create a review task 14 days ahead.
  - *Integrations:* each planned connection with its prerequisites. These can be ticked off with evidence, but the **Connect button stays disabled** until the integration is properly built and authorized.
- **Reports:** Ten ready-made reports, each showing its source and date range, with a CSV download: Pipeline, Sources, Collections, Delivery, Marketing, Workshops, Partners, Events, Work and Tech. Founders choose which roles see each report, and downloads are logged.
- **Settings:** Notification preferences, a who-sees-what overview, checklist template editors, the audit log (founders) and the list of businesses.

**Notifications** are created only on real events, such as a task assigned, blocked or unblocked, an approval requested or decided, or a payment to confirm. Each person can mute types.

---

## 6. How the data connects

```
Business ─┬─ Offers ── Price versions (approved, dated)
          │      └── Delivery templates (checklists)
          │
Campaign ─┐
Workshop ─┤
Partner  ─┼──► Deal (pipeline, stage, source) ──won──► Engagement (purchase) ──► Onboarding tasks
Event    ─┘                                               │
                                                          └──► Payments (sales enters, founder confirms) ──► Finance ACTUAL
Customer (account) ── Contacts ── Deals ── Engagements ── Payments

Project ── Milestones ── Tasks ──(links)──► offer · customer · deal · partner · campaign · event · tool
Budgets (campaign/event) and Partner terms ──► Approvals queue ──► applied on approval, effective-dated
Everything ──► Activity log (audit) and Notifications
```

---

## 7. What's in it today

| Data | Status |
|---|---|
| Businesses, offers, offer routes, role templates, Q1 assumptions, meeting cadence | Loaded from the kit's seed |
| Roadmap | 8 projects, milestones and 40 accountable tasks with owners, due dates and dependencies |
| Q1 KPI targets | 44 targets, labelled PLAN |
| Finance | Q1 base plan and scenario engine (founders) |
| Customers, deals, payments | **Empty in the live app.** Waiting for the purchase import (Stripe and QuickBooks exports) and the customer spreadsheet. |
| Campaigns, content, workshops, partners, events, tools | **Empty and ready** to be filled by the team |
| Team logins | Mitch and Olivia active; the rest not invited yet |
| Integrations | None connected (see below) |

---

## 8. Integrations: where each one stands

All integrations are **planned and off**. They're built in phases, each read-only first, and any action that changes something outside PULSE needs explicit approval.

| Connection | Phase | What it will do first (read-only) | Later, only with approval |
|---|---|---|---|
| QuickBooks Online | 2 | Accounting facts (invoices, payments, expenses); the accounting source of truth | Reconciliation suggestions only; never posts transactions on its own |
| HighLevel (GHL) | 2 | Contacts, opportunities, calendars, payment status | Approved create/update; never auto-messages borrowers |
| Meta Ads | 2 | Campaign spend, leads and insights | Drafted budget and creative changes, approved first |
| Google Ads | 3 | Spend and performance (needs a developer token) | Campaign changes after approval |
| Instagram / Facebook | 3 | Post metadata and insights | An approved publishing queue |
| Calendar | 3 | Read the schedule | Approved invites and notifications |
| YouTube | 4 | Verify the account; manual or CSV first | Scheduled uploads if officially supported |
| Grok / Grokbot | 4 | Inventory and health only | Drafting with limits and citations; nothing autonomous |
| LendRank | 4 | Status and usage, if an internal API exists | To be defined by Jervis |
| Obsidian notes | By hand | Founders choose individual `.md` notes and preview them in the browser. Saving is written but switched off until the founders approve it and its database change is applied (see `docs/next-steps.md`). Never connected to the vault. | Nothing automatic is planned |
| Stripe / Whop payment check | By hand | Founder-only preview on synthetic sample data: expected vs seen payments, every outcome a proposal for review. Real export files are refused unopened until their layouts are verified. Stripe and Whop stay the billing systems. | Nothing automatic is planned |
| GHL matching (offline) | 2 | Matching rules tested on synthetic data only. No connection; every proposal is withheld until PULSE can read its own records as one consistent snapshot. | Approved create/update, as above |
| Slack alerts | 3 | Founder-only preview of which events would alert and what a message would say. No token, no channel, sending switched off. | Sending, once a founder approval is recorded on the server |

Until a connection exists, the data is **entered by hand or imported from files** (CSV exports).

---

## 9. For agents bringing systems and data: how to hand things over

**Most useful to send:**

- **Exports, not logins.** CSV or Excel exports from Stripe, QuickBooks, GHL, Meta and Google Ads, with all columns and the full date range. Say which system and account each file came from.
- **Account maps.** Which ad accounts, GHL sub-accounts, QuickBooks company and Stripe account belong to which business (TLD, Agency, Conquer, Shared).
- **The tool list.** For each tool: name, vendor, purpose, owner, seats, billing (monthly, annual or usage), price and currency, renewal date, and whether it holds customer data.
- **Process documents.** Onboarding steps per offer, event playbooks, partner criteria. These become checklist templates.
- **People and owners.** Who owns which customer, campaign, partner or tool, plus each team member's work email for invites.
- **Decisions waiting on approval.** Proposed prices, budgets and partner terms, each with an effective date. These go through Approvals.

**Never send:**

- Passwords, API keys, tokens or anything that grants access
- Borrower loan files, SIN/SSN numbers, bank account or card numbers
- Data you aren't sure the company is allowed to use

**How data enters PULSE:**

| Kind of data | Route into PULSE |
|---|---|
| Past customers and purchases | Founder import in Customers (Stripe and QuickBooks first, reviewed before saving) |
| Ad spend and leads | Weekly entry per campaign (until Meta and Google are connected) |
| Content, workshops, partners, events, tools | Entered by their owners in each section |
| Prices, budgets, partner terms | Proposed, then approved by a founder with an effective date |
| Anything from a live system | Only after that integration is built, authorized and tested. Until then, files. |

**Source of truth when systems disagree:**

| Fact | Source of truth |
|---|---|
| Accounting | QuickBooks |
| Payment and sale status | Stripe or GHL (never added on top of QuickBooks as duplicate revenue) |
| Ad delivery, spend and currency | Meta and Google |
| Plans, owners, approvals and the connections between records | PULSE |

---

## 10. How it's built (for technical agents)

- **App:** Next.js 16 (App Router, server components, server actions), React 19, Tailwind 4, TypeScript. Hosted on Vercel.
- **Database and sign-in:** Supabase Postgres and Auth, in the project shared with KeyOps.
  - All PULSE tables are `public.pulse_*` (43 tables), and helper functions live in `pulse_private`.
  - **Row-level security is forced on every table.** The database enforces roles, founder two-step sign-in, ownership, "Done needs evidence", dependency rules, immutable submitted price versions, approval payload checks and an append-only audit log.
  - The app uses only the publishable key. **No service-role key is in the app.**
- **Changes:** Every write goes through a server action that re-checks identity, and the database checks again. Sensitive actions (approvals, imports, budgets, terms, checklists, reports) are database functions with their own permission checks.
- **Migrations:** `supabase/migrations/` (core, row-level security, seed, CRM, purchase import, ops areas, search-path hardening). They're idempotent and safe to re-run.
- **Tests:**
  - Database acceptance tests in `supabase/tests/` run per role and roll back automatically.
  - Unit tests (vitest) cover the finance engine and helpers.
  - End-to-end browser checks run as a founder and as the marketing role.
- **Code layout:**
  - `src/app/(app)/` holds the signed-in pages.
  - `actions.ts`, `crm-actions.ts` and `ops-actions.ts` hold every change the app can make.
  - `src/lib/finance/` holds the projection engine.
  - `src/lib/reports.ts` defines the reports.

---

## 11. Open decisions and what's next

1. **Import past customers and purchases:** waiting on Stripe and QuickBooks exports (steps in `docs/next-steps.md`).
2. **Invite the team:** Isaac, Jervis, Sammy and Carl need their work emails recorded and logins created.
3. **Confirm with the founders:**
   - real commission rates, fulfilment costs, overhead and exchange rates (the Q1 model is provisional)
   - which ad accounts, GHL sub-accounts and QuickBooks company map to each business
   - partner legal terms
   - event budgets
   - the Agency's name
4. **Phase 2 integrations:** QuickBooks (sandbox first), GHL and Meta, read-only. Each needs the account owner to authorize access.
