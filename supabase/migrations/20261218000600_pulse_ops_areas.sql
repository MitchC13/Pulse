-- PULSE: Marketing, Partners, Events, Reports, Tech inventory and Settings.
-- Everything here is entered by people. Nothing is synced from Meta, Google, HighLevel or a calendar,
-- and nothing is sent, posted or spent from PULSE. Money that needs a decision (campaign and event
-- budgets, partner terms) goes through the approval queue with an effective date.

create or replace function pulse_private.local_date(t timestamptz) returns date
language sql immutable set search_path = '' as $$ select (t at time zone 'America/Toronto')::date $$;

create or replace function pulse_private.is_role(p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(pulse_private.my_role()::text = p_role, false)
$$;

-- Founders and the marketing lead see ad spend and budgets (Isaac's scope in the kit).
create or replace function pulse_private.sees_ad_money() returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder() or pulse_private.is_role('marketing')
$$;

-- Founders and technology see what tools cost.
create or replace function pulse_private.sees_tool_costs() returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder() or pulse_private.is_role('technology')
$$;

-- ================================================================ marketing

create table if not exists public.pulse_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  business_id text not null default 'TLD' references public.pulse_businesses(id),
  platform text not null default 'meta' check (platform in ('meta','google','youtube','instagram','linkedin','email','other')),
  pipeline text not null default 'acquisition' check (pipeline in ('acquisition','recruiting','agency','partner','other')),
  objective text,
  status text not null default 'draft' check (status in ('draft','live','paused','ended')),
  currency text not null default 'USD' check (currency in ('USD','CAD')),
  start_date date,
  end_date date,
  owner_person_id uuid references public.pulse_people(id),
  external_ref text,                       -- the platform's campaign ID, typed in (no API link yet)
  notes text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

-- Weekly spend typed in from the ad platform. One row per campaign per week (Monday).
create table if not exists public.pulse_campaign_spend (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.pulse_campaigns(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  spend numeric(12,2) not null check (spend >= 0),
  currency text not null check (currency in ('USD','CAD')),
  leads int check (leads is null or leads >= 0),       -- null = not recorded, never zero by default
  note text,
  source text not null default 'manual' check (source in ('manual')),
  entered_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, week_start)
);

create table if not exists public.pulse_content_items (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  channel text not null check (channel in ('instagram','facebook','youtube','linkedin','tiktok','x','email','blog','podcast','other')),
  format text,
  pillar text,
  business_id text not null default 'TLD' references public.pulse_businesses(id),
  owner_person_id uuid references public.pulse_people(id),
  status text not null default 'idea' check (status in ('idea','drafting','in_review','approved','scheduled','published','archived')),
  planned_for date,
  published_on date,
  caption text,
  cta text,
  asset_url text check (asset_url is null or asset_url ~* '^https?://'),
  published_url text check (published_url is null or published_url ~* '^https?://'),
  campaign_id uuid references public.pulse_campaigns(id) on delete set null,
  approved_by uuid references public.pulse_people(id),
  approved_at timestamptz,
  notes text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pulse_content_planned_idx on public.pulse_content_items(planned_for);

-- ================================================================ partners

create table if not exists public.pulse_partners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  kind text not null default 'brokerage' check (kind in ('brokerage','team','referral','other')),
  business_id text not null default 'TLD' references public.pulse_businesses(id),
  account_id uuid references public.pulse_accounts(id) on delete set null,
  status text not null default 'prospect' check (status in ('prospect','discovery','negotiating','pilot','active','paused','ended')),
  owner_person_id uuid references public.pulse_people(id),
  contact_name text,
  contact_email text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone text,
  agents_reported int check (agents_reported is null or agents_reported >= 0),
  agents_verified boolean not null default false,
  fit jsonb not null default '{}',          -- criterion -> true/false; a missing key means not assessed yet
  pilot_start date,
  pilot_end date,
  agreement_status text not null default 'none' check (agreement_status in ('none','pending','approved')),
  notes text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (pilot_end is null or pilot_start is null or pilot_end >= pilot_start)
);

-- Commercial terms. Founders only; created and decided through the approval queue.
create table if not exists public.pulse_partner_agreements (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.pulse_partners(id) on delete cascade,
  version int not null,
  model text not null check (model in ('standard','distribution','strategic')),
  settlement text not null check (settlement in ('none','co_sell','bulk')),
  commission_rate numeric(5,4) check (commission_rate is null or (commission_rate > 0 and commission_rate <= 0.5)),
  bulk_price numeric(12,2) check (bulk_price is null or bulk_price >= 0),
  currency text not null default 'USD' check (currency in ('USD','CAD')),
  effective_date date not null,
  end_date date,
  terms_summary text not null check (length(btrim(terms_summary)) > 0),
  document_url text check (document_url is null or document_url ~* '^https?://'),
  status text not null default 'pending' check (status in ('pending','approved','rejected','superseded')),
  approval_id uuid references public.pulse_approvals(id),
  requested_by uuid references public.pulse_people(id),
  approved_by uuid references public.pulse_people(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (partner_id, version),
  check (end_date is null or end_date >= effective_date - 1),
  -- Co-sell OR bulk, never both.
  check ((settlement = 'co_sell' and commission_rate is not null and bulk_price is null)
      or (settlement = 'bulk' and bulk_price is not null and commission_rate is null)
      or (settlement = 'none' and commission_rate is null and bulk_price is null))
);

-- ================================================================ events

create table if not exists public.pulse_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  business_id text not null default 'TLD' references public.pulse_businesses(id),
  format text not null default 'dinner' check (format in ('dinner','mastermind','workshop','conference','meetup','webinar','other')),
  status text not null default 'idea' check (status in ('idea','planning','go','done','cancelled')),
  starts_at timestamptz,
  ends_at timestamptz,
  venue text,
  city text,
  capacity int check (capacity is null or capacity > 0),
  rsvp_target int check (rsvp_target is null or rsvp_target > 0),
  owner_person_id uuid references public.pulse_people(id),
  host_person_id uuid references public.pulse_people(id),
  partner_id uuid references public.pulse_partners(id) on delete set null,
  purpose text,
  audience text,
  speaker_brief text,
  debrief text,
  feedback text,
  go_decided_by uuid references public.pulse_people(id),
  go_decided_at timestamptz,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

create table if not exists public.pulse_event_rsvps (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.pulse_events(id) on delete cascade,
  contact_id uuid references public.pulse_contacts(id) on delete set null,
  guest_name text not null check (length(btrim(guest_name)) > 0),
  guest_email text check (guest_email is null or guest_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  company text,
  status text not null default 'invited' check (status in ('invited','yes','maybe','no','attended','no_show')),
  plus_ones int not null default 0 check (plus_ones between 0 and 10),
  consent_followup text not null default 'unknown' check (consent_followup in ('unknown','granted','declined')),
  note text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pulse_event_rsvps_email_uq on public.pulse_event_rsvps(event_id, lower(guest_email)) where guest_email is not null;

create table if not exists public.pulse_event_vendors (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.pulse_events(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  service text,
  contact text,
  status text not null default 'considering' check (status in ('considering','quoted','booked','paid','cancelled')),
  quote_amount numeric(12,2) check (quote_amount is null or quote_amount >= 0),
  currency text not null default 'USD' check (currency in ('USD','CAD')),
  note text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ================================================================ workshops (after partners: a workshop can be co-hosted)

create table if not exists public.pulse_workshops (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('acquisition','recruiting','partner','other')),
  title text not null check (length(btrim(title)) > 0),
  starts_at timestamptz not null,
  host_person_id uuid references public.pulse_people(id),
  partner_id uuid references public.pulse_partners(id) on delete set null,
  campaign_id uuid references public.pulse_campaigns(id) on delete set null,
  status text not null default 'scheduled' check (status in ('scheduled','held','cancelled')),
  registered int check (registered is null or registered >= 0),
  attended int check (attended is null or attended >= 0),
  booked int check (booked is null or booked >= 0),
  recording_url text check (recording_url is null or recording_url ~* '^https?://'),
  notes text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, starts_at)
);

-- ================================================================ budgets (campaigns and events)

create table if not exists public.pulse_budgets (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('campaign','event')),
  entity_id uuid not null,
  amount numeric(12,2) not null check (amount >= 0),
  currency text not null check (currency in ('USD','CAD')),
  period text not null check (period in ('monthly','total')),
  effective_date date not null,
  note text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  approval_id uuid references public.pulse_approvals(id),
  requested_by uuid references public.pulse_people(id),
  decided_by uuid references public.pulse_people(id),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pulse_budgets_entity_idx on public.pulse_budgets(entity_type, entity_id, status, effective_date);

-- ================================================================ tech inventory

create table if not exists public.pulse_tools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  vendor text,
  category text not null default 'other' check (category in ('crm','ads','accounting','payments','ai','website','communication','analytics','design','productivity','storage','other')),
  business_id text references public.pulse_businesses(id),
  owner_person_id uuid references public.pulse_people(id),
  purpose text,
  environment text not null default 'production' check (environment in ('production','sandbox','internal')),
  seats int check (seats is null or seats >= 0),
  renewal_date date,
  access_status text not null default 'unknown' check (access_status in ('active','pending','revoked','unknown')),
  data_class text not null default 'internal' check (data_class in ('public','internal','confidential','restricted')),
  risk text check (risk in ('low','medium','high')),
  integration_provider text references public.pulse_integrations(provider) on delete set null,
  status text not null default 'active' check (status in ('active','trial','cancelling','cancelled')),
  replacement text,
  url text check (url is null or url ~* '^https?://'),
  notes text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pulse_tools_name_uq on public.pulse_tools(lower(name));

-- What a tool costs, from a date. Kept apart so only founders and technology can read it.
create table if not exists public.pulse_tool_costs (
  id uuid primary key default gen_random_uuid(),
  tool_id uuid not null references public.pulse_tools(id) on delete cascade,
  billing text not null check (billing in ('monthly','annual','one_time','usage','free')),
  amount numeric(12,2) check (amount is null or amount >= 0),   -- null = unknown (usage-based or not checked)
  currency text not null default 'USD' check (currency in ('USD','CAD')),
  effective_date date not null,
  note text,
  entered_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  unique (tool_id, effective_date),
  check (billing <> 'free' or coalesce(amount, 0) = 0)
);

-- Integration prerequisites ticked off with evidence. Connecting stays a separate, later build.
create table if not exists public.pulse_integration_checks (
  id uuid primary key default gen_random_uuid(),
  provider text not null references public.pulse_integrations(provider) on delete cascade,
  item text not null,
  evidence text not null check (length(btrim(evidence)) > 0),
  done_by uuid references public.pulse_people(id),
  done_at timestamptz not null default now(),
  unique (provider, item)
);

-- ================================================================ reports & settings

create table if not exists public.pulse_report_access (
  id uuid primary key default gen_random_uuid(),
  report_key text not null unique,
  roles text[] not null default '{}'
    check (roles <@ array['marketing','technology','sales','member_success','viewer']::text[]),
  updated_by uuid references public.pulse_people(id),
  updated_at timestamptz not null default now()
);

create table if not exists public.pulse_notification_prefs (
  person_id uuid not null references public.pulse_people(id) on delete cascade,
  kind text not null check (kind ~ '^[a-z_]{2,40}$'),
  muted boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (person_id, kind)
);

-- ================================================================ links from tasks and deals

alter table public.pulse_tasks add column if not exists partner_id uuid references public.pulse_partners(id) on delete set null;
alter table public.pulse_tasks add column if not exists campaign_id uuid references public.pulse_campaigns(id) on delete set null;
alter table public.pulse_tasks add column if not exists event_id uuid references public.pulse_events(id) on delete set null;
alter table public.pulse_tasks add column if not exists tool_id uuid references public.pulse_tools(id) on delete set null;
create index if not exists pulse_tasks_partner_idx on public.pulse_tasks(partner_id) where partner_id is not null;
create index if not exists pulse_tasks_campaign_idx on public.pulse_tasks(campaign_id) where campaign_id is not null;
create index if not exists pulse_tasks_event_idx on public.pulse_tasks(event_id) where event_id is not null;
create index if not exists pulse_tasks_tool_idx on public.pulse_tasks(tool_id) where tool_id is not null;

-- Where a deal came from, so every source number leads back to the deals behind it.
alter table public.pulse_opportunities add column if not exists campaign_id uuid references public.pulse_campaigns(id) on delete set null;
alter table public.pulse_opportunities add column if not exists workshop_id uuid references public.pulse_workshops(id) on delete set null;
alter table public.pulse_opportunities add column if not exists partner_id uuid references public.pulse_partners(id) on delete set null;
alter table public.pulse_opportunities add column if not exists event_id uuid references public.pulse_events(id) on delete set null;
create index if not exists pulse_opps_campaign_idx on public.pulse_opportunities(campaign_id) where campaign_id is not null;
create index if not exists pulse_opps_workshop_idx on public.pulse_opportunities(workshop_id) where workshop_id is not null;
create index if not exists pulse_opps_partner_idx on public.pulse_opportunities(partner_id) where partner_id is not null;
create index if not exists pulse_opps_event_idx on public.pulse_opportunities(event_id) where event_id is not null;

-- ================================================================ helpers that need the tables

create or replace function pulse_private.runs_event(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder() or exists (
    select 1 from public.pulse_events e
     where e.id = p_event and pulse_private.is_member()
       and pulse_private.current_person_id() in (e.owner_person_id, e.host_person_id))
$$;

create or replace function pulse_private.has_approved_budget(p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pulse_budgets b where b.entity_type = p_type and b.entity_id = p_id and b.status = 'approved')
$$;

create or replace function pulse_private.can_view_report(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder() or exists (
    select 1 from public.pulse_report_access r
     where r.report_key = p_key and pulse_private.is_member() and pulse_private.my_role()::text = any (r.roles))
$$;

-- Muted notification kinds are skipped.
create or replace function pulse_private.notify(p_recipient uuid, p_kind text, p_title text, p_body text,
  p_link text, p_entity_type text, p_entity_id text, p_dedupe text) returns void
language sql security definer set search_path = '' as $$
  insert into public.pulse_notifications(recipient_person_id, kind, title, body, link, entity_type, entity_id, dedupe_key)
  select p_recipient, p_kind, p_title, p_body, p_link, p_entity_type, p_entity_id, p_dedupe
  where p_recipient is not null
    and p_recipient is distinct from pulse_private.current_person_id()  -- don't notify yourself
    and not exists (select 1 from public.pulse_notification_prefs n
                     where n.person_id = p_recipient and n.kind = p_kind and n.muted)
  on conflict (dedupe_key) do nothing
$$;

-- ================================================================ guards

do $$
declare t text;
begin
  foreach t in array array['pulse_campaigns','pulse_campaign_spend','pulse_content_items','pulse_partners','pulse_events',
    'pulse_event_rsvps','pulse_event_vendors','pulse_workshops','pulse_tools']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function pulse_private.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;

create or replace function pulse_private.campaign_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.currency is distinct from old.currency
     and (exists (select 1 from public.pulse_campaign_spend s where s.campaign_id = new.id)
       or exists (select 1 from public.pulse_budgets b where b.entity_type = 'campaign' and b.entity_id = new.id and b.status <> 'rejected')) then
    raise exception 'This campaign already has spend or a budget in %; its currency can''t change', old.currency using errcode = 'P0001';
  end if;
  if new.status = 'live' and (tg_op = 'INSERT' or old.status is distinct from 'live')
     and not pulse_private.has_approved_budget('campaign', new.id) then
    raise exception 'A campaign goes live only after its budget is approved' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_campaigns_guard on public.pulse_campaigns;
create trigger pulse_campaigns_guard before insert or update on public.pulse_campaigns for each row execute function pulse_private.campaign_guard();

create or replace function pulse_private.spend_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Spend is always recorded in the campaign's own currency; nothing is converted.
  new.currency := (select c.currency from public.pulse_campaigns c where c.id = new.campaign_id);
  if new.week_start > pulse_private.local_date(now()) then
    raise exception 'Spend is recorded after it happens; that week hasn''t started' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.campaign_id is distinct from old.campaign_id then
    raise exception 'Move spend by deleting and re-entering it' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_campaign_spend_guard on public.pulse_campaign_spend;
create trigger pulse_campaign_spend_guard before insert or update on public.pulse_campaign_spend for each row execute function pulse_private.spend_guard();

-- Content: nothing is scheduled or marked published without approval, and editing approved
-- words or assets sends the item back for review (the approval covers exactly what was seen).
create or replace function pulse_private.content_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_can_approve boolean := pulse_private.is_founder() or pulse_private.is_role('marketing');
begin
  -- Changing approved words, assets or channel needs a fresh approval. An approver who edits re-approves;
  -- anyone else's edit sends it back to review.
  if tg_op = 'UPDATE' and old.status in ('approved','scheduled') and new.status <> 'archived'
     and (new.title, coalesce(new.caption, ''), coalesce(new.cta, ''), coalesce(new.asset_url, ''), new.channel)
         is distinct from (old.title, coalesce(old.caption, ''), coalesce(old.cta, ''), coalesce(old.asset_url, ''), old.channel) then
    if v_can_approve and new.status in ('approved','scheduled','published') then
      new.approved_by := pulse_private.current_person_id(); new.approved_at := now();
    else
      new.status := 'in_review';
    end if;
  end if;
  if new.status in ('idea','drafting','in_review') then
    new.approved_by := null; new.approved_at := null;
  end if;
  if new.status = 'approved' and (tg_op = 'INSERT' or old.status in ('idea','drafting','in_review','archived')) then
    if not v_can_approve then
      raise exception 'Only a founder or marketing can approve content' using errcode = '42501';
    end if;
    new.approved_by := pulse_private.current_person_id(); new.approved_at := now();
  end if;
  if new.status in ('scheduled','published') then
    if new.approved_at is null then
      raise exception 'Approve it before it''s scheduled or published' using errcode = 'P0001';
    end if;
    if new.status = 'scheduled' and new.planned_for is null then
      raise exception 'Pick the date it goes out' using errcode = 'P0001';
    end if;
    if new.status = 'published' and new.published_on is null then
      new.published_on := pulse_private.local_date(now());
    end if;
  end if;
  if new.status <> 'published' then new.published_on := null; end if;
  return new;
end $$;
drop trigger if exists pulse_content_guard on public.pulse_content_items;
create trigger pulse_content_guard before insert or update on public.pulse_content_items for each row execute function pulse_private.content_guard();

create or replace function pulse_private.workshop_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.attended is not null and new.registered is not null and new.attended > new.registered then
    raise exception 'More attended than registered; check the counts' using errcode = 'P0001';
  end if;
  if new.status = 'held' and new.starts_at > now() then
    raise exception 'It can''t be held before it starts' using errcode = 'P0001';
  end if;
  if new.status <> 'held' and (new.attended is not null or new.booked is not null) then
    raise exception 'Attendance and bookings are recorded once the workshop is held' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_workshops_guard on public.pulse_workshops;
create trigger pulse_workshops_guard before insert or update on public.pulse_workshops for each row execute function pulse_private.workshop_guard();

create or replace function pulse_private.partner_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  for k in select jsonb_object_keys(new.fit) loop
    if k not in ('network','recruiting_intent','campaign_funding','leadership','internal_comms','can_host_workshop','transparency','commitment_90d')
       or jsonb_typeof(new.fit -> k) <> 'boolean' then
      raise exception 'Unknown fit criterion %', k using errcode = '22023';
    end if;
  end loop;
  if (tg_op = 'INSERT' and new.agreement_status <> 'none')
     or (tg_op = 'UPDATE' and new.agreement_status is distinct from old.agreement_status
         and coalesce(current_setting('pulse.approval_exec', true), '') <> 'on'
         and coalesce(current_setting('pulse.partner_exec', true), '') <> 'on') then
    raise exception 'Agreement status changes only through the approval queue' using errcode = 'P0001';
  end if;
  if new.status in ('pilot','active') and (tg_op = 'INSERT' or old.status not in ('pilot','active'))
     and new.agreement_status <> 'approved' then
    raise exception 'A partner starts a pilot only after their agreement is approved' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_partners_guard on public.pulse_partners;
create trigger pulse_partners_guard before insert or update on public.pulse_partners for each row execute function pulse_private.partner_guard();

create or replace function pulse_private.event_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'go' and (tg_op = 'INSERT' or old.status is distinct from 'go') then
    if not pulse_private.is_founder() then
      raise exception 'Only a founder makes the go decision' using errcode = '42501';
    end if;
    if new.starts_at is null then raise exception 'Set the date before deciding go' using errcode = 'P0001'; end if;
    if not pulse_private.has_approved_budget('event', new.id) then
      raise exception 'The event budget must be approved before a go decision' using errcode = 'P0001';
    end if;
    new.go_decided_by := pulse_private.current_person_id(); new.go_decided_at := now();
  end if;
  if new.status = 'done' and (tg_op = 'INSERT' or old.status is distinct from 'done') then
    if new.starts_at is null or new.starts_at > now() then
      raise exception 'An event is done only after it has happened' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists pulse_events_guard on public.pulse_events;
create trigger pulse_events_guard before insert or update on public.pulse_events for each row execute function pulse_private.event_guard();

create or replace function pulse_private.rsvp_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz;
begin
  select starts_at into v_start from public.pulse_events where id = new.event_id;
  if new.status in ('attended','no_show') and (v_start is null or v_start > now()) then
    raise exception 'Attendance is recorded after the event starts' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.event_id is distinct from old.event_id then
    raise exception 'An RSVP belongs to one event' using errcode = 'P0001';
  end if;
  if new.contact_id is not null and not pulse_private.can_see_account((select account_id from public.pulse_contacts where id = new.contact_id)) then
    raise exception 'You can only link customers you can see' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists pulse_event_rsvps_guard on public.pulse_event_rsvps;
create trigger pulse_event_rsvps_guard before insert or update on public.pulse_event_rsvps for each row execute function pulse_private.rsvp_guard();

create or replace function pulse_private.integration_check_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.pulse_integrations i where i.provider = new.provider and new.item = any (i.prerequisites)) then
    raise exception 'That isn''t one of this integration''s prerequisites' using errcode = 'P0001';
  end if;
  new.done_by := pulse_private.current_person_id(); new.done_at := now();
  return new;
end $$;
drop trigger if exists pulse_integration_checks_guard on public.pulse_integration_checks;
create trigger pulse_integration_checks_guard before insert on public.pulse_integration_checks for each row execute function pulse_private.integration_check_guard();

-- Checklist templates (onboarding per offer, events) must stay well-formed.
create or replace function pulse_private.template_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s jsonb; n int := 0;
begin
  if jsonb_typeof(new.steps) <> 'array' or jsonb_array_length(new.steps) = 0 then
    raise exception 'A checklist needs at least one step' using errcode = '22023';
  end if;
  if jsonb_array_length(new.steps) > 40 then raise exception 'Keep a checklist to 40 steps or fewer' using errcode = '22023'; end if;
  for s in select * from jsonb_array_elements(new.steps) loop
    n := n + 1;
    if coalesce(btrim(s ->> 'title'), '') = '' then raise exception 'Step % needs a title', n using errcode = '22023'; end if;
    if s ? 'offset_days' and (jsonb_typeof(s -> 'offset_days') <> 'number' or abs((s ->> 'offset_days')::numeric) > 365) then
      raise exception 'Step %: days must be a whole number within a year', n using errcode = '22023';
    end if;
    if coalesce(s ->> 'owner', '') not in ('deal_owner','success','offer_owner','finance','event_owner','host',
        'founder','marketing','technology','sales','member_success') then
      raise exception 'Step %: unknown owner "%"', n, s ->> 'owner' using errcode = '22023';
    end if;
  end loop;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pulse_delivery_templates_guard on public.pulse_delivery_templates;
create trigger pulse_delivery_templates_guard before insert or update on public.pulse_delivery_templates for each row execute function pulse_private.template_guard();

-- Deals: attribution must point at real, visible records (FKs check existence).
-- Audit
drop trigger if exists pulse_campaigns_audit on public.pulse_campaigns;
create trigger pulse_campaigns_audit after insert or update on public.pulse_campaigns for each row execute function pulse_private.audit('campaign');
drop trigger if exists pulse_campaign_spend_audit on public.pulse_campaign_spend;
create trigger pulse_campaign_spend_audit after insert or update on public.pulse_campaign_spend for each row execute function pulse_private.audit('campaign_spend', 'true');
drop trigger if exists pulse_content_audit on public.pulse_content_items;
create trigger pulse_content_audit after insert or update on public.pulse_content_items for each row execute function pulse_private.audit('content');
drop trigger if exists pulse_workshops_audit on public.pulse_workshops;
create trigger pulse_workshops_audit after insert or update on public.pulse_workshops for each row execute function pulse_private.audit('workshop');
drop trigger if exists pulse_partners_audit on public.pulse_partners;
create trigger pulse_partners_audit after insert or update on public.pulse_partners for each row execute function pulse_private.audit('partner');
drop trigger if exists pulse_partner_agreements_audit on public.pulse_partner_agreements;
create trigger pulse_partner_agreements_audit after insert or update on public.pulse_partner_agreements for each row execute function pulse_private.audit('partner_agreement', 'true');
drop trigger if exists pulse_events_audit on public.pulse_events;
create trigger pulse_events_audit after insert or update on public.pulse_events for each row execute function pulse_private.audit('event');
drop trigger if exists pulse_event_vendors_audit on public.pulse_event_vendors;
create trigger pulse_event_vendors_audit after insert or update on public.pulse_event_vendors for each row execute function pulse_private.audit('event_vendor', 'true');
drop trigger if exists pulse_budgets_audit on public.pulse_budgets;
create trigger pulse_budgets_audit after insert or update on public.pulse_budgets for each row execute function pulse_private.audit('budget', 'true');
drop trigger if exists pulse_tools_audit on public.pulse_tools;
create trigger pulse_tools_audit after insert or update on public.pulse_tools for each row execute function pulse_private.audit('tool');
drop trigger if exists pulse_tool_costs_audit on public.pulse_tool_costs;
create trigger pulse_tool_costs_audit after insert or update on public.pulse_tool_costs for each row execute function pulse_private.audit('tool_cost', 'true');
drop trigger if exists pulse_integration_checks_audit on public.pulse_integration_checks;
create trigger pulse_integration_checks_audit after insert on public.pulse_integration_checks for each row execute function pulse_private.audit('integration_check');
drop trigger if exists pulse_report_access_audit on public.pulse_report_access;
create trigger pulse_report_access_audit after insert or update on public.pulse_report_access for each row execute function pulse_private.audit('report_access');

-- ================================================================ RPC

-- Ask for a campaign or event budget. Applies only once a founder approves it.
create or replace function public.pulse_propose_budget(p_entity_type text, p_entity_id uuid, p_amount numeric,
  p_currency text, p_period text, p_effective_date date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_name text; v_cur text; v_prev public.pulse_budgets; v_budget uuid; v_payload jsonb; v_approval uuid;
begin
  if v_me is null then raise exception 'Not a PULSE member' using errcode = '42501'; end if;
  if p_entity_type = 'campaign' then
    if not pulse_private.sees_ad_money() then raise exception 'Only founders and marketing set campaign budgets' using errcode = '42501'; end if;
    select name, currency into v_name, v_cur from public.pulse_campaigns where id = p_entity_id;
    if v_name is null then raise exception 'Unknown campaign' using errcode = 'P0002'; end if;
    if p_currency is distinct from v_cur then raise exception 'Budget must be in the campaign''s currency (%)', v_cur using errcode = '22023'; end if;
  elsif p_entity_type = 'event' then
    if not pulse_private.runs_event(p_entity_id) then raise exception 'Only founders and the event owner set its budget' using errcode = '42501'; end if;
    select name into v_name from public.pulse_events where id = p_entity_id;
    if v_name is null then raise exception 'Unknown event' using errcode = 'P0002'; end if;
    if p_period <> 'total' then raise exception 'An event budget is a total' using errcode = '22023'; end if;
  else
    raise exception 'Budgets are for campaigns and events' using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 0 then raise exception 'Enter the budget amount' using errcode = '22023'; end if;
  if p_effective_date is null then raise exception 'Effective date is required' using errcode = '22023'; end if;
  if p_currency not in ('USD','CAD') then raise exception 'Currency must be USD or CAD' using errcode = '22023'; end if;
  if p_period not in ('monthly','total') then raise exception 'Period must be monthly or total' using errcode = '22023'; end if;
  if exists (select 1 from public.pulse_budgets where entity_type = p_entity_type and entity_id = p_entity_id and status = 'pending') then
    raise exception 'A budget request is already waiting for a decision' using errcode = 'P0001';
  end if;

  select * into v_prev from public.pulse_budgets
   where entity_type = p_entity_type and entity_id = p_entity_id and status = 'approved'
   order by effective_date desc, created_at desc limit 1;
  insert into public.pulse_budgets(entity_type, entity_id, amount, currency, period, effective_date, note, requested_by)
  values (p_entity_type, p_entity_id, round(p_amount, 2), p_currency, p_period, p_effective_date, nullif(btrim(p_note), ''), v_me)
  returning id into v_budget;

  v_payload := jsonb_build_object('budget_id', v_budget, 'entity_type', p_entity_type, 'entity_id', p_entity_id, 'name', v_name,
    'amount', round(p_amount, 2), 'currency', p_currency, 'period', p_period, 'effective_date', p_effective_date);
  insert into public.pulse_approvals(kind, title, entity_type, entity_id, payload, payload_hash, old_values, impact, requested_by)
  values ('budget', 'Budget: ' || v_name, p_entity_type, p_entity_id::text, v_payload, md5(v_payload::text),
    case when v_prev.id is null then null else jsonb_build_object('amount', v_prev.amount, 'currency', v_prev.currency,
      'period', v_prev.period, 'effective_date', v_prev.effective_date) end,
    'Sets the spending limit from the effective date. PULSE spends nothing itself; this is the approved ceiling.', v_me)
  returning id into v_approval;
  update public.pulse_budgets set approval_id = v_approval where id = v_budget;

  perform pulse_private.notify(p.id, 'approval_requested', 'Approval needed: budget for ' || v_name, null, '/approvals',
    'approval', v_approval::text, 'approval:' || v_approval || ':' || p.id)
  from public.pulse_people p where p.role = 'founder' and p.status = 'active';
  return v_approval;
end $$;

-- Propose partner terms. Founders only; another founder (or the same, recorded) approves.
create or replace function public.pulse_propose_partner_agreement(p_partner uuid, p_model text, p_settlement text,
  p_commission_rate numeric, p_bulk_price numeric, p_currency text, p_effective_date date, p_end_date date,
  p_terms text, p_document_url text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_partner public.pulse_partners; v_prev public.pulse_partner_agreements;
  v_id uuid; v_next int; v_payload jsonb; v_approval uuid;
begin
  if not pulse_private.is_founder_mfa() then
    raise exception 'Founder access with two-factor verification is required for partner terms' using errcode = '42501';
  end if;
  select * into v_partner from public.pulse_partners where id = p_partner;
  if v_partner.id is null then raise exception 'Unknown partner' using errcode = 'P0002'; end if;
  if p_effective_date is null then raise exception 'Effective date is required' using errcode = '22023'; end if;
  if exists (select 1 from public.pulse_partner_agreements where partner_id = p_partner and status = 'pending') then
    raise exception 'Terms for this partner are already waiting for a decision' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pulse_partner_agreements where partner_id = p_partner and status = 'approved' and effective_date >= p_effective_date) then
    raise exception 'Approved terms already start on or after that date; pick a later effective date' using errcode = 'P0001';
  end if;
  select * into v_prev from public.pulse_partner_agreements where partner_id = p_partner and status = 'approved'
   order by effective_date desc limit 1;
  select coalesce(max(version), 0) + 1 into v_next from public.pulse_partner_agreements where partner_id = p_partner;

  insert into public.pulse_partner_agreements(partner_id, version, model, settlement, commission_rate, bulk_price, currency,
    effective_date, end_date, terms_summary, document_url, requested_by)
  values (p_partner, v_next, p_model, p_settlement, p_commission_rate, p_bulk_price, coalesce(p_currency, 'USD'),
    p_effective_date, p_end_date, btrim(p_terms), nullif(btrim(p_document_url), ''), v_me)
  returning id into v_id;

  v_payload := jsonb_build_object('agreement_id', v_id, 'partner_id', p_partner, 'partner', v_partner.name, 'version', v_next,
    'model', p_model, 'settlement', p_settlement, 'commission_rate', p_commission_rate, 'bulk_price', p_bulk_price,
    'currency', coalesce(p_currency, 'USD'), 'effective_date', p_effective_date, 'end_date', p_end_date);
  insert into public.pulse_approvals(kind, title, entity_type, entity_id, payload, payload_hash, old_values, impact, requested_by)
  values ('partner_agreement', v_partner.name || ' terms v' || v_next, 'partner_agreement', v_id::text, v_payload, md5(v_payload::text),
    case when v_prev.id is null then null else jsonb_build_object('model', v_prev.model, 'settlement', v_prev.settlement,
      'commission_rate', v_prev.commission_rate, 'bulk_price', v_prev.bulk_price, 'effective_date', v_prev.effective_date,
      'end_date', v_prev.end_date, 'version', v_prev.version) end,
    'Commission is earned on collected revenue from sales credited to this partner while the terms are in effect. Approving records the terms; it doesn''t sign anything or pay anyone.', v_me)
  returning id into v_approval;
  update public.pulse_partner_agreements set approval_id = v_approval where id = v_id;
  perform set_config('pulse.partner_exec', 'on', true);
  update public.pulse_partners set agreement_status = case when agreement_status = 'approved' then 'approved' else 'pending' end where id = p_partner;
  perform set_config('pulse.partner_exec', 'off', true);

  perform pulse_private.notify(p.id, 'approval_requested', 'Approval needed: ' || v_partner.name || ' terms v' || v_next, null,
    '/approvals', 'approval', v_approval::text, 'approval:' || v_approval || ':' || p.id)
  from public.pulse_people p where p.role = 'founder' and p.status = 'active';
  return v_approval;
end $$;

-- Decide an approval. Same as before, plus budgets and partner terms.
create or replace function public.pulse_decide_approval(p_approval_id uuid, p_decision text, p_note text, p_payload_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_a public.pulse_approvals;
  v_status public.pulse_approval_status;
  v_ok boolean := true;
  v_fail_note text := 'The record no longer matches the approved request';
  v_ag public.pulse_partner_agreements;
  v_pid uuid;
begin
  if not pulse_private.is_founder_mfa() then
    raise exception 'Founder access with two-factor verification is required to decide approvals' using errcode = '42501';
  end if;
  if p_decision not in ('approve','reject') then raise exception 'Decision must be approve or reject' using errcode = '22023'; end if;
  select * into v_a from public.pulse_approvals where id = p_approval_id for update;
  if v_a.id is null then raise exception 'Unknown approval' using errcode = 'P0002'; end if;
  if v_a.status <> 'pending' then raise exception 'This request was already %', v_a.status using errcode = 'P0001'; end if;
  if v_a.expires_at < now() then
    update public.pulse_approvals set status = 'expired' where id = v_a.id;
    if v_a.kind = 'budget' then
      update public.pulse_budgets set status = 'rejected', decided_at = now() where id = (v_a.payload ->> 'budget_id')::uuid and status = 'pending';
    end if;
    raise exception 'This request expired; ask for a fresh one' using errcode = 'P0001';
  end if;
  if p_payload_hash is distinct from v_a.payload_hash or md5(v_a.payload::text) <> v_a.payload_hash then
    raise exception 'The request changed since you opened it; reload and review again' using errcode = 'P0001';
  end if;

  perform set_config('pulse.approval_exec', 'on', true);
  if p_decision = 'reject' then
    v_status := 'rejected';
    if v_a.kind = 'offer_price_version' then
      update public.pulse_offer_versions set approval_status = 'rejected' where id = (v_a.payload ->> 'version_id')::uuid;
    elsif v_a.kind = 'budget' then
      update public.pulse_budgets set status = 'rejected', decided_by = v_me, decided_at = now()
       where id = (v_a.payload ->> 'budget_id')::uuid and status = 'pending';
    elsif v_a.kind = 'partner_agreement' then
      update public.pulse_partner_agreements set status = 'rejected'
       where id = (v_a.payload ->> 'agreement_id')::uuid and status = 'pending' returning partner_id into v_pid;
      update public.pulse_partners p set agreement_status =
        case when exists (select 1 from public.pulse_partner_agreements g where g.partner_id = p.id and g.status = 'approved') then 'approved' else 'none' end
       where p.id = v_pid;
    end if;
  else
    v_status := 'executed';
    if v_a.kind = 'offer_price_version' then
      update public.pulse_offer_versions
         set approval_status = 'approved', approved_by = v_me, approved_at = now()
       where id = (v_a.payload ->> 'version_id')::uuid and approval_status = 'pending'
         and price_usd is not distinct from (v_a.payload ->> 'price_usd')::numeric
         and effective_date = (v_a.payload ->> 'effective_date')::date;
      v_ok := found;
      v_fail_note := 'Version no longer matches the approved payload';
    elsif v_a.kind = 'budget' then
      update public.pulse_budgets set status = 'approved', decided_by = v_me, decided_at = now()
       where id = (v_a.payload ->> 'budget_id')::uuid and status = 'pending'
         and amount = (v_a.payload ->> 'amount')::numeric and currency = v_a.payload ->> 'currency'
         and period = v_a.payload ->> 'period' and effective_date = (v_a.payload ->> 'effective_date')::date;
      v_ok := found;
    elsif v_a.kind = 'partner_agreement' then
      if exists (select 1 from public.pulse_partner_agreements g
                  where g.partner_id = (v_a.payload ->> 'partner_id')::uuid and g.status = 'approved'
                    and g.effective_date >= (v_a.payload ->> 'effective_date')::date) then
        v_ok := false; v_fail_note := 'Other approved terms start on or after this date';
      else
        update public.pulse_partner_agreements set status = 'approved', approved_by = v_me, approved_at = now()
         where id = (v_a.payload ->> 'agreement_id')::uuid and status = 'pending'
           and model = v_a.payload ->> 'model' and settlement = v_a.payload ->> 'settlement'
           and commission_rate is not distinct from (v_a.payload ->> 'commission_rate')::numeric
           and bulk_price is not distinct from (v_a.payload ->> 'bulk_price')::numeric
           and currency = v_a.payload ->> 'currency'
           and effective_date = (v_a.payload ->> 'effective_date')::date
           and end_date is not distinct from (v_a.payload ->> 'end_date')::date
        returning * into v_ag;
        v_ok := v_ag.id is not null;
        if v_ok then
          -- Earlier terms end the day before the new ones begin.
          update public.pulse_partner_agreements
             set status = 'superseded',
                 end_date = case when end_date is null or end_date >= v_ag.effective_date then v_ag.effective_date - 1 else end_date end
           where partner_id = v_ag.partner_id and status = 'approved' and id <> v_ag.id;
          update public.pulse_partners set agreement_status = 'approved' where id = v_ag.partner_id;
        end if;
      end if;
    end if;
    if not v_ok then
      update public.pulse_approvals set status = 'failed', decided_by = v_me, decided_at = now(), decision_note = v_fail_note where id = v_a.id;
      perform set_config('pulse.approval_exec', 'off', true);
      return jsonb_build_object('status', 'failed', 'reason', v_fail_note);
    end if;
  end if;
  perform set_config('pulse.approval_exec', 'off', true);

  update public.pulse_approvals set status = v_status, decided_by = v_me, decided_at = now(), decision_note = p_note
   where id = v_a.id;
  perform pulse_private.notify(v_a.requested_by, 'approval_decided',
    (case when v_status = 'rejected' then 'Rejected: ' else 'Approved: ' end) || v_a.title, p_note,
    '/approvals', 'approval', v_a.id::text, 'decided:' || v_a.id);
  return jsonb_build_object('status', v_status);
end $$;

-- Standard event checklist, from the "_event" template. Runs once per event.
create or replace function public.pulse_event_checklist(p_event uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  e public.pulse_events; s jsonb; v_owner uuid; n int := 0; v_me uuid := pulse_private.current_person_id(); v_base date; r record;
begin
  if not pulse_private.runs_event(p_event) then raise exception 'Only founders and the event owner can do this' using errcode = '42501'; end if;
  select * into e from public.pulse_events where id = p_event;
  if exists (select 1 from public.pulse_tasks where event_id = p_event and step_kind like 'event:%') then
    raise exception 'This event already has its checklist' using errcode = 'P0001';
  end if;
  v_base := pulse_private.local_date(e.starts_at);
  for s in select * from jsonb_array_elements(coalesce((select steps from public.pulse_delivery_templates where offer_id = '_event'), '[]')) loop
    n := n + 1;
    v_owner := case s ->> 'owner'
      when 'event_owner' then e.owner_person_id
      when 'host' then coalesce(e.host_person_id, e.owner_person_id)
      else (select p.id from public.pulse_people p where p.role::text = s ->> 'owner' and p.status <> 'revoked' order by p.name limit 1)
    end;
    insert into public.pulse_tasks(key, title, description, business_id, owner_person_id, due_date, required, source, created_by, event_id, partner_id, step_kind)
    values ('EV-' || lpad(nextval('pulse_private.event_key_seq')::text, 3, '0'),
      (s ->> 'title') || ' · ' || e.name, s ->> 'description', e.business_id, coalesce(v_owner, e.owner_person_id, v_me),
      v_base + coalesce((s ->> 'offset_days')::int, 0), coalesce((s ->> 'required')::boolean, true),
      'Event checklist', v_me, e.id, e.partner_id, 'event:' || n);
  end loop;
  for r in select distinct t.owner_person_id as pid from public.pulse_tasks t where t.event_id = e.id and t.owner_person_id is not null loop
    perform pulse_private.notify(r.pid, 'event_checklist', 'Event checklist: ' || e.name, 'You have steps in the event checklist.',
      '/events/' || e.id, 'event', e.id::text, 'eventchecklist:' || e.id || ':' || r.pid);
  end loop;
  return n;
end $$;
create sequence if not exists pulse_private.event_key_seq;

-- Follow-up tasks for attendees who said yes to follow-up. Never contacts anyone itself.
create or replace function public.pulse_event_followups(p_event uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  e public.pulse_events; g record; n int := 0; v_me uuid := pulse_private.current_person_id(); v_owner uuid; v_acc uuid;
begin
  if not pulse_private.runs_event(p_event) then raise exception 'Only founders and the event owner can do this' using errcode = '42501'; end if;
  select * into e from public.pulse_events where id = p_event;
  if e.starts_at is null or e.starts_at > now() then raise exception 'Follow-ups come after the event' using errcode = 'P0001'; end if;
  v_owner := coalesce((select p.id from public.pulse_people p where p.role = 'member_success' and p.status <> 'revoked' order by p.name limit 1), e.owner_person_id);
  for g in select * from public.pulse_event_rsvps where event_id = p_event and status = 'attended' and consent_followup = 'granted' loop
    if exists (select 1 from public.pulse_tasks where event_id = p_event and step_kind = 'event_followup:' || g.id) then continue; end if;
    select account_id into v_acc from public.pulse_contacts where id = g.contact_id;
    insert into public.pulse_tasks(key, title, description, business_id, owner_person_id, due_date, source, created_by, event_id, account_id, step_kind)
    values ('EV-' || lpad(nextval('pulse_private.event_key_seq')::text, 3, '0'),
      'Follow up: ' || g.guest_name || ' (' || e.name || ')',
      'They attended and agreed to a follow-up.' || coalesce(' Note: ' || g.note, ''),
      e.business_id, v_owner, pulse_private.local_date(now()) + 3, 'Event follow-up', v_me, e.id, v_acc, 'event_followup:' || g.id);
    n := n + 1;
  end loop;
  if n > 0 then
    perform pulse_private.notify(v_owner, 'event_followups', n || ' event follow-ups: ' || e.name, null, '/events/' || e.id,
      'event', e.id::text, 'eventfollowups:' || e.id || ':' || n || ':' || now()::date);
  end if;
  return n;
end $$;

-- Renewal review task for a tool, owned by the tool's owner.
create or replace function public.pulse_tool_renewal_task(p_tool uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.pulse_tools; v_id uuid; v_me uuid := pulse_private.current_person_id();
begin
  if not pulse_private.sees_tool_costs() then raise exception 'Only founders and technology can do this' using errcode = '42501'; end if;
  select * into t from public.pulse_tools where id = p_tool;
  if t.id is null then raise exception 'Unknown tool' using errcode = 'P0002'; end if;
  if t.renewal_date is null then raise exception 'Set the renewal date first' using errcode = 'P0001'; end if;
  if exists (select 1 from public.pulse_tasks where tool_id = p_tool and step_kind = 'renewal:' || t.renewal_date) then
    raise exception 'There''s already a review task for this renewal' using errcode = 'P0001';
  end if;
  insert into public.pulse_tasks(key, title, description, business_id, owner_person_id, due_date, source, created_by, tool_id, step_kind)
  values ('TK-' || lpad(nextval('pulse_private.tool_key_seq')::text, 3, '0'),
    'Review renewal: ' || t.name,
    'Renews ' || to_char(t.renewal_date, 'Mon DD, YYYY') || '. Decide keep, downgrade or cancel; check seats and who still needs access.',
    coalesce(t.business_id, 'SHARED'), coalesce(t.owner_person_id, v_me), greatest(t.renewal_date - 14, pulse_private.local_date(now())),
    'Tech inventory', v_me, t.id, 'renewal:' || t.renewal_date)
  returning id into v_id;
  return v_id;
end $$;
create sequence if not exists pulse_private.tool_key_seq;

-- Counts behind Partners, Workshops and Events pages. Counts only, no money, so every member can see them.
create or replace function public.pulse_attribution_counts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not pulse_private.is_member() then '{}'::jsonb else jsonb_build_object(
    'campaign', coalesce((select jsonb_object_agg(k, v) from (select campaign_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where stage = 'won'), 'open', count(*) filter (where stage not in ('won','lost'))) v from public.pulse_opportunities where campaign_id is not null group by campaign_id) x), '{}'),
    'workshop', coalesce((select jsonb_object_agg(k, v) from (select workshop_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where stage = 'won'), 'open', count(*) filter (where stage not in ('won','lost'))) v from public.pulse_opportunities where workshop_id is not null group by workshop_id) x), '{}'),
    'partner', coalesce((select jsonb_object_agg(k, v) from (select partner_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where stage = 'won'), 'open', count(*) filter (where stage not in ('won','lost'))) v from public.pulse_opportunities where partner_id is not null group by partner_id) x), '{}'),
    'event', coalesce((select jsonb_object_agg(k, v) from (select event_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where stage = 'won'), 'open', count(*) filter (where stage not in ('won','lost'))) v from public.pulse_opportunities where event_id is not null group by event_id) x), '{}')
  ) end
$$;

-- Commission earned under approved co-sell terms on confirmed collections. Founders only.
create or replace function public.pulse_partner_commissions(p_partner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  if not pulse_private.is_founder_mfa() then raise exception 'Founders only' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.received_on, x.deal_key), '[]') into v_rows from (
    select c.id, c.received_on, c.amount, c.currency, o.key as deal_key, o.id as opportunity_id, a.name as customer, a.id as account_id,
           g.version as terms_version, g.settlement, g.commission_rate,
           case when g.settlement = 'co_sell' then round(c.amount * g.commission_rate, 2) end as commission
      from public.pulse_collections c
      join public.pulse_engagements e on e.id = c.engagement_id
      join public.pulse_opportunities o on o.id = e.opportunity_id
      join public.pulse_accounts a on a.id = c.account_id
      left join lateral (select * from public.pulse_partner_agreements g
                          where g.partner_id = o.partner_id and g.status in ('approved','superseded')
                            and g.effective_date <= c.received_on and (g.end_date is null or g.end_date >= c.received_on)
                          order by g.effective_date desc limit 1) g on true
     where o.partner_id = p_partner and c.status = 'confirmed') x;
  return jsonb_build_object('rows', v_rows,
    'totals', coalesce((select jsonb_object_agg(cur, jsonb_build_object('collected', col, 'commission', com)) from (
       select r ->> 'currency' cur, sum((r ->> 'amount')::numeric) col, sum((r ->> 'commission')::numeric) com
         from jsonb_array_elements(v_rows) r group by 1) t), '{}'));
end $$;

-- ================================================================ reports
-- One function serves every report as aggregates. It checks who may see the report, so a report a founder
-- shares with a role shows that role the totals without opening up the rows underneath.
create or replace function public.pulse_report(p_key text, p_from date, p_to date, p_export boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v jsonb;
  v_today date := pulse_private.local_date(now());
begin
  if not pulse_private.is_member() then raise exception 'Not a PULSE member' using errcode = '42501'; end if;
  if p_key not in ('pipeline','sources','collections','delivery','marketing','workshops','partners','events','work','tech') then
    raise exception 'Unknown report' using errcode = '22023';
  end if;
  if pulse_private.is_founder() and not pulse_private.is_founder_mfa() then
    raise exception 'Two-factor verification is required' using errcode = '42501';
  end if;
  if not pulse_private.can_view_report(p_key) then
    raise exception 'This report isn''t shared with your role' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'Pick a valid date range' using errcode = '22023'; end if;
  if p_to - p_from > 1100 then raise exception 'Pick a range of 3 years or less' using errcode = '22023'; end if;

  if p_key = 'pipeline' then
    v := jsonb_build_object(
      'by_pipeline', coalesce((select jsonb_agg(to_jsonb(x) order by x.pipeline) from (
          select pipeline, count(*) as created,
                 count(*) filter (where stage in ('new','workshop','booked','held')) as open,
                 count(*) filter (where stage = 'won') as won, count(*) filter (where stage = 'lost') as lost,
                 round(count(*) filter (where stage = 'won')::numeric / nullif(count(*) filter (where stage in ('won','lost')), 0), 3) as win_rate
            from public.pulse_opportunities where pulse_private.local_date(created_at) between p_from and p_to group by pipeline) x), '[]'),
      'held', coalesce((select jsonb_agg(to_jsonb(x) order by x.pipeline) from (
          select o.pipeline, count(distinct o.id) as held, count(distinct o.id) filter (where o.stage = 'won') as won,
                 round(count(distinct o.id) filter (where o.stage = 'won')::numeric / nullif(count(distinct o.id), 0), 3) as close_rate
            from public.pulse_opportunity_events ev join public.pulse_opportunities o on o.id = ev.opportunity_id
           where ev.to_stage = 'held' and pulse_private.local_date(ev.created_at) between p_from and p_to group by o.pipeline) x), '[]'));

  elsif p_key = 'sources' then
    v := jsonb_build_object(
      'by_source', coalesce((select jsonb_agg(to_jsonb(x) order by x.deals desc, x.source) from (
          select source, count(*) as deals, count(*) filter (where stage = 'won') as won, count(*) filter (where stage = 'lost') as lost
            from public.pulse_opportunities where pulse_private.local_date(created_at) between p_from and p_to group by source) x), '[]'),
      'by_record', coalesce((select jsonb_agg(to_jsonb(x) order by x.deals desc, x.name) from (
          select 'campaign' as kind, c.id, c.name, count(o.id) as deals, count(o.id) filter (where o.stage = 'won') as won
            from public.pulse_campaigns c join public.pulse_opportunities o on o.campaign_id = c.id
           where pulse_private.local_date(o.created_at) between p_from and p_to group by c.id, c.name
          union all
          select 'workshop', w.id, w.title || ' ' || to_char(pulse_private.local_date(w.starts_at), 'Mon DD'), count(o.id), count(o.id) filter (where o.stage = 'won')
            from public.pulse_workshops w join public.pulse_opportunities o on o.workshop_id = w.id
           where pulse_private.local_date(o.created_at) between p_from and p_to group by w.id
          union all
          select 'partner', p.id, p.name, count(o.id), count(o.id) filter (where o.stage = 'won')
            from public.pulse_partners p join public.pulse_opportunities o on o.partner_id = p.id
           where pulse_private.local_date(o.created_at) between p_from and p_to group by p.id, p.name
          union all
          select 'event', e.id, e.name, count(o.id), count(o.id) filter (where o.stage = 'won')
            from public.pulse_events e join public.pulse_opportunities o on o.event_id = e.id
           where pulse_private.local_date(o.created_at) between p_from and p_to group by e.id, e.name) x), '[]'));

  elsif p_key = 'collections' then
    v := jsonb_build_object(
      'by_month', coalesce((select jsonb_agg(to_jsonb(x) order by x.month desc, x.currency) from (
          select to_char(received_on, 'YYYY-MM') as month, currency, sum(amount) as amount, count(*) as payments, count(distinct account_id) as customers
            from public.pulse_collections where status = 'confirmed' and received_on between p_from and p_to group by 1, 2) x), '[]'),
      'by_offer', coalesce((select jsonb_agg(to_jsonb(x) order by x.offer, x.currency) from (
          select coalesce(f.name, 'Not linked to a purchase') as offer, c.currency, sum(c.amount) as amount, count(*) as payments
            from public.pulse_collections c left join public.pulse_engagements e on e.id = c.engagement_id
            left join public.pulse_offers f on f.id = e.offer_id
           where c.status = 'confirmed' and c.received_on between p_from and p_to group by 1, 2) x), '[]'));

  elsif p_key = 'delivery' then
    v := jsonb_build_object('by_offer', coalesce((select jsonb_agg(to_jsonb(x) order by x.offer) from (
        select f.name as offer, count(*) as started,
               count(*) filter (where s.total > 0 and s.done = s.total) as completed,
               round(avg(s.days) filter (where s.total > 0 and s.done = s.total), 1) as avg_days_to_complete,
               sum(s.overdue) as steps_overdue_now, sum(s.blocked) as steps_blocked_now
          from public.pulse_engagements e join public.pulse_offers f on f.id = e.offer_id
          cross join lateral (
            select count(*) filter (where t.required) as total,
                   count(*) filter (where t.required and t.state in ('done','cancelled')) as done,
                   max(pulse_private.local_date(t.completed_at)) - e.start_date as days,
                   count(*) filter (where t.state not in ('done','cancelled') and t.due_date < v_today) as overdue,
                   count(*) filter (where t.state = 'blocked') as blocked
              from public.pulse_tasks t where t.engagement_id = e.id) s
         where e.start_date between p_from and p_to and s.total > 0
         group by f.name) x), '[]'));

  elsif p_key = 'marketing' then
    v := jsonb_build_object(
      'by_month', coalesce((select jsonb_agg(to_jsonb(x) order by x.month desc) from (
          select to_char(m, 'YYYY-MM') as month,
                 (select sum(s.spend) from public.pulse_campaign_spend s where s.currency = 'USD' and date_trunc('month', s.week_start) = m and s.week_start between p_from and p_to) as spend_usd,
                 (select sum(s.spend) from public.pulse_campaign_spend s where s.currency = 'CAD' and date_trunc('month', s.week_start) = m and s.week_start between p_from and p_to) as spend_cad,
                 (select sum(k.target) from public.pulse_kpi_targets k where k.metric_key in ('acquisition_ad_spend','recruiting_ad_spend') and k.period = to_char(m, 'YYYY-MM')) as plan_usd,
                 (select k.target from public.pulse_kpi_targets k where k.metric_key = 'paid_ads_ceiling' and k.period = to_char(m, 'YYYY-MM')) as ceiling_usd
            from generate_series(date_trunc('month', p_from), date_trunc('month', p_to), interval '1 month') m) x), '[]'),
      'by_campaign', coalesce((select jsonb_agg(to_jsonb(x) order by x.spend desc nulls last, x.name) from (
          select c.id, c.name, c.platform, c.pipeline, c.currency, sp.spend, sp.leads, d.deals, d.won,
                 round(sp.spend / nullif(sp.leads, 0), 2) as cost_per_lead,
                 round(sp.spend / nullif(d.won, 0), 2) as cost_per_win
            from public.pulse_campaigns c
            cross join lateral (select sum(s.spend) as spend, sum(s.leads) as leads from public.pulse_campaign_spend s
                                 where s.campaign_id = c.id and s.week_start between p_from and p_to) sp
            cross join lateral (select count(*) as deals, count(*) filter (where o.stage = 'won') as won from public.pulse_opportunities o
                                 where o.campaign_id = c.id and pulse_private.local_date(o.created_at) between p_from and p_to) d
           where sp.spend is not null or d.deals > 0) x), '[]'));

  elsif p_key = 'workshops' then
    v := jsonb_build_object('rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.date desc) from (
        select w.id, pulse_private.local_date(w.starts_at) as date, w.kind, w.title, w.status, w.registered, w.attended,
               round(w.attended::numeric / nullif(w.registered, 0), 3) as show_rate, w.booked,
               (select count(*) from public.pulse_opportunities o where o.workshop_id = w.id) as deals,
               (select count(*) from public.pulse_opportunities o where o.workshop_id = w.id and o.stage = 'won') as won
          from public.pulse_workshops w where pulse_private.local_date(w.starts_at) between p_from and p_to) x), '[]'));

  elsif p_key = 'partners' then
    v := jsonb_build_object('rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.name) from (
        select p.id, p.name, p.status, p.agreement_status,
               (select count(*) from jsonb_each(p.fit) f where f.value = 'true'::jsonb) as fit_yes,
               (select count(*) from jsonb_each(p.fit)) as fit_assessed,
               p.agents_reported,
               (select count(*) from public.pulse_opportunities o where o.partner_id = p.id and pulse_private.local_date(o.created_at) between p_from and p_to) as deals,
               (select count(*) from public.pulse_opportunities o where o.partner_id = p.id and o.stage = 'won' and pulse_private.local_date(o.created_at) between p_from and p_to) as won,
               (select count(*) from public.pulse_workshops w where w.partner_id = p.id and pulse_private.local_date(w.starts_at) between p_from and p_to) as workshops
          from public.pulse_partners p) x), '[]'));

  elsif p_key = 'events' then
    v := jsonb_build_object('rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.date desc nulls last) from (
        select e.id, pulse_private.local_date(e.starts_at) as date, e.name, e.status, e.rsvp_target, e.capacity,
               (select count(*) from public.pulse_event_rsvps r where r.event_id = e.id) as invited,
               (select count(*) + coalesce(sum(r.plus_ones), 0) from public.pulse_event_rsvps r where r.event_id = e.id and r.status in ('yes','attended','no_show')) as said_yes,
               (select count(*) from public.pulse_event_rsvps r where r.event_id = e.id and r.status = 'attended') as attended,
               (select count(*) from public.pulse_opportunities o where o.event_id = e.id) as deals,
               (select count(*) from public.pulse_opportunities o where o.event_id = e.id and o.stage = 'won') as won
          from public.pulse_events e
         where e.starts_at is null or pulse_private.local_date(e.starts_at) between p_from and p_to) x), '[]'));

  elsif p_key = 'work' then
    v := jsonb_build_object('by_person', coalesce((select jsonb_agg(to_jsonb(x) order by x.person) from (
        select p.name as person,
               count(t.id) filter (where t.state not in ('done','cancelled')) as open,
               count(t.id) filter (where t.state not in ('done','cancelled') and t.due_date < v_today) as overdue,
               count(t.id) filter (where t.state = 'blocked') as blocked,
               count(t.id) filter (where t.state = 'done' and pulse_private.local_date(t.completed_at) between p_from and p_to) as done,
               round(count(t.id) filter (where t.state = 'done' and pulse_private.local_date(t.completed_at) between p_from and p_to and t.due_date is not null and pulse_private.local_date(t.completed_at) <= t.due_date)::numeric
                 / nullif(count(t.id) filter (where t.state = 'done' and pulse_private.local_date(t.completed_at) between p_from and p_to and t.due_date is not null), 0), 3) as on_time_rate
          from public.pulse_people p left join public.pulse_tasks t on t.owner_person_id = p.id
         where p.status <> 'revoked' group by p.name) x), '[]'));

  elsif p_key = 'tech' then
    v := jsonb_build_object(
      'run_rate', coalesce((select jsonb_agg(to_jsonb(x) order by x.currency) from (
          select cur.currency, count(*) as tools,
                 round(sum(case cur.billing when 'monthly' then cur.amount when 'annual' then cur.amount / 12 else 0 end), 2) as monthly,
                 count(*) filter (where cur.amount is null and cur.billing <> 'free') as unknown_cost
            from public.pulse_tools t
            join lateral (select * from public.pulse_tool_costs k where k.tool_id = t.id and k.effective_date <= v_today
                           order by k.effective_date desc limit 1) cur on true
           where t.status in ('active','trial','cancelling') group by cur.currency) x), '[]'),
      'renewals', coalesce((select jsonb_agg(to_jsonb(x) order by x.renewal_date) from (
          select t.id, t.name, t.renewal_date, p.name as owner, cur.billing, cur.amount, cur.currency
            from public.pulse_tools t left join public.pulse_people p on p.id = t.owner_person_id
            left join lateral (select * from public.pulse_tool_costs k where k.tool_id = t.id and k.effective_date <= v_today
                                order by k.effective_date desc limit 1) cur on true
           where t.renewal_date between p_from and p_to and t.status <> 'cancelled') x), '[]'),
      'no_cost', (select count(*) from public.pulse_tools t where t.status <> 'cancelled'
                    and not exists (select 1 from public.pulse_tool_costs k where k.tool_id = t.id)));
  end if;

  if p_export then
    insert into public.pulse_activity(actor_person_id, actor_user_id, entity_type, entity_id, action, new_values, sensitive)
    values (pulse_private.current_person_id(), auth.uid(), 'report', p_key, 'export',
      jsonb_build_object('from', p_from, 'to', p_to), p_key in ('collections','marketing','tech'));
  end if;
  return v;
end $$;

-- ================================================================ RLS

do $$
declare t text;
begin
  foreach t in array array['pulse_campaigns','pulse_campaign_spend','pulse_content_items','pulse_workshops','pulse_partners',
    'pulse_partner_agreements','pulse_events','pulse_event_rsvps','pulse_event_vendors','pulse_budgets','pulse_tools',
    'pulse_tool_costs','pulse_integration_checks','pulse_report_access','pulse_notification_prefs']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
  end loop;
end $$;

-- Campaigns: everyone sees them; founders and marketing run them.
grant select, insert on public.pulse_campaigns to authenticated;
grant update (name, business_id, platform, pipeline, objective, status, currency, start_date, end_date, owner_person_id, external_ref, notes)
  on public.pulse_campaigns to authenticated;
drop policy if exists member_read on public.pulse_campaigns;
create policy member_read on public.pulse_campaigns for select to authenticated using (pulse_private.is_member());
drop policy if exists marketing_insert on public.pulse_campaigns;
create policy marketing_insert on public.pulse_campaigns for insert to authenticated
  with check (pulse_private.sees_ad_money() and created_by = pulse_private.current_person_id());
drop policy if exists marketing_update on public.pulse_campaigns;
create policy marketing_update on public.pulse_campaigns for update to authenticated
  using (pulse_private.sees_ad_money()) with check (pulse_private.sees_ad_money());

grant select, insert, delete on public.pulse_campaign_spend to authenticated;
grant update (spend, leads, note) on public.pulse_campaign_spend to authenticated;
drop policy if exists ad_money on public.pulse_campaign_spend;
create policy ad_money on public.pulse_campaign_spend for all to authenticated
  using (pulse_private.sees_ad_money()) with check (pulse_private.sees_ad_money() and entered_by = pulse_private.current_person_id());

grant select on public.pulse_budgets to authenticated;
drop policy if exists scoped_read on public.pulse_budgets;
create policy scoped_read on public.pulse_budgets for select to authenticated
  using (pulse_private.is_founder()
      or (entity_type = 'campaign' and pulse_private.is_role('marketing'))
      or (entity_type = 'event' and pulse_private.runs_event(entity_id)));

grant select, insert on public.pulse_content_items to authenticated;
grant update (title, channel, format, pillar, business_id, owner_person_id, status, planned_for, published_on, caption, cta,
  asset_url, published_url, campaign_id, notes) on public.pulse_content_items to authenticated;
drop policy if exists member_read on public.pulse_content_items;
create policy member_read on public.pulse_content_items for select to authenticated using (pulse_private.is_member());
drop policy if exists marketing_insert on public.pulse_content_items;
create policy marketing_insert on public.pulse_content_items for insert to authenticated
  with check (pulse_private.sees_ad_money() and created_by = pulse_private.current_person_id());
drop policy if exists owner_update on public.pulse_content_items;
create policy owner_update on public.pulse_content_items for update to authenticated
  using (pulse_private.sees_ad_money() or owner_person_id = pulse_private.current_person_id())
  with check (pulse_private.sees_ad_money() or owner_person_id = pulse_private.current_person_id());

grant select, insert on public.pulse_workshops to authenticated;
grant update (title, starts_at, host_person_id, partner_id, campaign_id, status, registered, attended, booked, recording_url, notes)
  on public.pulse_workshops to authenticated;
drop policy if exists member_read on public.pulse_workshops;
create policy member_read on public.pulse_workshops for select to authenticated using (pulse_private.is_member());
drop policy if exists marketing_insert on public.pulse_workshops;
create policy marketing_insert on public.pulse_workshops for insert to authenticated
  with check (pulse_private.sees_ad_money() and created_by = pulse_private.current_person_id());
drop policy if exists team_update on public.pulse_workshops;
create policy team_update on public.pulse_workshops for update to authenticated
  using (pulse_private.sees_ad_money() or pulse_private.is_role('sales') or host_person_id = pulse_private.current_person_id())
  with check (pulse_private.sees_ad_money() or pulse_private.is_role('sales') or host_person_id = pulse_private.current_person_id());

-- Partners: the list is shared; commercial terms are founders only.
grant select, insert on public.pulse_partners to authenticated;
grant update (name, kind, business_id, account_id, status, owner_person_id, contact_name, contact_email, contact_phone,
  agents_reported, agents_verified, fit, pilot_start, pilot_end, notes) on public.pulse_partners to authenticated;
drop policy if exists member_read on public.pulse_partners;
create policy member_read on public.pulse_partners for select to authenticated using (pulse_private.is_member());
drop policy if exists team_insert on public.pulse_partners;
create policy team_insert on public.pulse_partners for insert to authenticated
  with check ((pulse_private.is_founder() or pulse_private.is_role('sales') or pulse_private.is_role('technology'))
              and created_by = pulse_private.current_person_id()
              and (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id()));
drop policy if exists owner_update on public.pulse_partners;
create policy owner_update on public.pulse_partners for update to authenticated
  using (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
  with check (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id());

grant select on public.pulse_partner_agreements to authenticated;
drop policy if exists founder_mfa on public.pulse_partner_agreements;
create policy founder_mfa on public.pulse_partner_agreements for select to authenticated using (pulse_private.is_founder_mfa());

-- Events: the board is shared; guests and vendors are for founders, the owner and the host.
grant select, insert on public.pulse_events to authenticated;
grant update (name, business_id, format, status, starts_at, ends_at, venue, city, capacity, rsvp_target, owner_person_id,
  host_person_id, partner_id, purpose, audience, speaker_brief, debrief, feedback) on public.pulse_events to authenticated;
drop policy if exists member_read on public.pulse_events;
create policy member_read on public.pulse_events for select to authenticated using (pulse_private.is_member());
drop policy if exists founder_insert on public.pulse_events;
create policy founder_insert on public.pulse_events for insert to authenticated
  with check (pulse_private.is_founder() and created_by = pulse_private.current_person_id());
drop policy if exists runner_update on public.pulse_events;
create policy runner_update on public.pulse_events for update to authenticated
  using (pulse_private.runs_event(id)) with check (pulse_private.runs_event(id));

grant select, insert, delete on public.pulse_event_rsvps to authenticated;
grant update (guest_name, guest_email, company, contact_id, status, plus_ones, consent_followup, note) on public.pulse_event_rsvps to authenticated;
drop policy if exists runner_all on public.pulse_event_rsvps;
create policy runner_all on public.pulse_event_rsvps for all to authenticated
  using (pulse_private.runs_event(event_id)) with check (pulse_private.runs_event(event_id));

grant select, insert, delete on public.pulse_event_vendors to authenticated;
grant update (name, service, contact, status, quote_amount, currency, note) on public.pulse_event_vendors to authenticated;
drop policy if exists runner_all on public.pulse_event_vendors;
create policy runner_all on public.pulse_event_vendors for all to authenticated
  using (pulse_private.runs_event(event_id)) with check (pulse_private.runs_event(event_id));

-- Tech inventory: everyone sees tools and owners; costs are founders + technology.
grant select, insert on public.pulse_tools to authenticated;
grant update (name, vendor, category, business_id, owner_person_id, purpose, environment, seats, renewal_date, access_status,
  data_class, risk, integration_provider, status, replacement, url, notes) on public.pulse_tools to authenticated;
drop policy if exists member_read on public.pulse_tools;
create policy member_read on public.pulse_tools for select to authenticated using (pulse_private.is_member());
drop policy if exists tech_insert on public.pulse_tools;
create policy tech_insert on public.pulse_tools for insert to authenticated
  with check (pulse_private.sees_tool_costs() and created_by = pulse_private.current_person_id());
drop policy if exists tech_update on public.pulse_tools;
create policy tech_update on public.pulse_tools for update to authenticated
  using (pulse_private.sees_tool_costs()) with check (pulse_private.sees_tool_costs());

grant select, insert, delete on public.pulse_tool_costs to authenticated;
drop policy if exists tech_costs on public.pulse_tool_costs;
create policy tech_costs on public.pulse_tool_costs for all to authenticated
  using (pulse_private.sees_tool_costs()) with check (pulse_private.sees_tool_costs() and entered_by = pulse_private.current_person_id());

grant select, insert, delete on public.pulse_integration_checks to authenticated;
drop policy if exists member_read on public.pulse_integration_checks;
create policy member_read on public.pulse_integration_checks for select to authenticated using (pulse_private.is_member());
drop policy if exists tech_write on public.pulse_integration_checks;
create policy tech_write on public.pulse_integration_checks for insert to authenticated
  with check (pulse_private.sees_tool_costs() or exists (select 1 from public.pulse_integrations i
    where i.provider = pulse_integration_checks.provider and i.owner_person_id = pulse_private.current_person_id()));
drop policy if exists tech_delete on public.pulse_integration_checks;
create policy tech_delete on public.pulse_integration_checks for delete to authenticated
  using (pulse_private.sees_tool_costs() or done_by = pulse_private.current_person_id());

grant select on public.pulse_report_access to authenticated;
grant update (roles, updated_by, updated_at) on public.pulse_report_access to authenticated;
drop policy if exists member_read on public.pulse_report_access;
create policy member_read on public.pulse_report_access for select to authenticated using (pulse_private.is_member());
drop policy if exists founder_update on public.pulse_report_access;
create policy founder_update on public.pulse_report_access for update to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());

grant select, insert, update, delete on public.pulse_notification_prefs to authenticated;
drop policy if exists own_prefs on public.pulse_notification_prefs;
create policy own_prefs on public.pulse_notification_prefs for all to authenticated
  using (person_id = pulse_private.current_person_id()) with check (person_id = pulse_private.current_person_id());

-- Checklist templates: founders edit.
grant insert, update (name, steps) on public.pulse_delivery_templates to authenticated;
drop policy if exists founder_write on public.pulse_delivery_templates;
create policy founder_write on public.pulse_delivery_templates for update to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());
drop policy if exists founder_insert on public.pulse_delivery_templates;
create policy founder_insert on public.pulse_delivery_templates for insert to authenticated
  with check (pulse_private.is_founder_mfa());

-- Deals record where they came from.
grant update (campaign_id, workshop_id, partner_id, event_id) on public.pulse_opportunities to authenticated;

-- The activity log now also covers these areas for founders; members keep seeing work items only.

revoke execute on function public.pulse_propose_budget(text, uuid, numeric, text, text, date, text) from public, anon;
revoke execute on function public.pulse_propose_partner_agreement(uuid, text, text, numeric, numeric, text, date, date, text, text) from public, anon;
revoke execute on function public.pulse_event_checklist(uuid) from public, anon;
revoke execute on function public.pulse_event_followups(uuid) from public, anon;
revoke execute on function public.pulse_tool_renewal_task(uuid) from public, anon;
revoke execute on function public.pulse_attribution_counts() from public, anon;
revoke execute on function public.pulse_partner_commissions(uuid) from public, anon;
revoke execute on function public.pulse_report(text, date, date, boolean) from public, anon;
grant execute on function public.pulse_propose_budget(text, uuid, numeric, text, text, date, text) to authenticated;
grant execute on function public.pulse_propose_partner_agreement(uuid, text, text, numeric, numeric, text, date, date, text, text) to authenticated;
grant execute on function public.pulse_event_checklist(uuid) to authenticated;
grant execute on function public.pulse_event_followups(uuid) to authenticated;
grant execute on function public.pulse_tool_renewal_task(uuid) to authenticated;
grant execute on function public.pulse_attribution_counts() to authenticated;
grant execute on function public.pulse_partner_commissions(uuid) to authenticated;
grant execute on function public.pulse_report(text, date, date, boolean) to authenticated;
revoke execute on all functions in schema pulse_private from public, anon;
grant execute on all functions in schema pulse_private to authenticated;
revoke all on sequence pulse_private.event_key_seq, pulse_private.tool_key_seq from public, anon, authenticated;

-- ================================================================ defaults (idempotent; no business data)

-- Who sees each report by default. Founders always see every report and can change this in Reports.
insert into public.pulse_report_access(report_key, roles) values
  ('pipeline', array['sales']), ('sources', array['marketing','sales']), ('collections', array[]::text[]),
  ('delivery', array['member_success']), ('marketing', array['marketing']), ('workshops', array['marketing','sales']),
  ('partners', array['sales']), ('events', array[]::text[]),
  ('work', array['marketing','technology','sales','member_success']), ('tech', array['technology'])
on conflict (report_key) do nothing;

-- Event checklist (editable in Settings). Days are relative to the event date.
insert into public.pulse_delivery_templates(offer_id, name, steps) values
('_event', 'Private event checklist', '[
  {"title":"Write the event brief: purpose, audience, outcome","owner":"event_owner","offset_days":-60,"required":true},
  {"title":"Set the budget and get it approved","owner":"event_owner","offset_days":-56,"required":true},
  {"title":"Choose venue and format","owner":"event_owner","offset_days":-50,"required":true},
  {"title":"Get vendor quotes (venue, food, AV)","owner":"event_owner","offset_days":-45,"required":true},
  {"title":"Speaker and content plan","owner":"host","offset_days":-40,"required":true},
  {"title":"Build the invite list and RSVP target","owner":"event_owner","offset_days":-35,"required":true},
  {"title":"Approve the invitation wording, then send it","owner":"host","offset_days":-30,"required":true,"description":"PULSE doesn''t send invitations. Send from your own tools once the wording is approved."},
  {"title":"Go / no-go: RSVPs, budget, consent and vendor plan","owner":"founder","offset_days":-6,"required":true},
  {"title":"Confirm vendors and run of show","owner":"event_owner","offset_days":-4,"required":true},
  {"title":"Final headcount and attendee consent check","owner":"event_owner","offset_days":-1,"required":true},
  {"title":"Debrief: attendance, feedback, opportunities","owner":"event_owner","offset_days":2,"required":true},
  {"title":"Follow up with attendees who agreed to it","owner":"member_success","offset_days":3,"required":true}
]'::jsonb)
on conflict (offer_id) do nothing;
