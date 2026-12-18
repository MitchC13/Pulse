-- PULSE Phase 1: manual Customers, Sales pipeline, engagements, collected payments and onboarding.
-- Everything is entered by people (no CRM sync yet). Minimal PII; never borrower data.
-- Access: founders see all; everyone else sees only customers they're assigned to or working on.

-- ================================================================ tables

create table if not exists public.pulse_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  kind text not null default 'individual' check (kind in ('individual','team','brokerage','agency','other')),
  status text not null default 'prospect' check (status in ('prospect','customer','former','archived')),
  health text check (health in ('good','watch','at_risk')),          -- null = not assessed
  owner_person_id uuid references public.pulse_people(id),          -- sales owner
  success_person_id uuid references public.pulse_people(id),        -- member success owner
  website text,
  region text,                                                     -- province/state
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  notes text,
  external_source text,
  external_id text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pulse_accounts_external_uq on public.pulse_accounts(external_source, external_id) where external_id is not null;
create index if not exists pulse_accounts_owner_idx on public.pulse_accounts(owner_person_id);
create index if not exists pulse_accounts_success_idx on public.pulse_accounts(success_person_id);

create table if not exists public.pulse_contacts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.pulse_accounts(id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) > 0),
  email text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text,
  role_title text,
  is_primary boolean not null default false,
  consent_marketing text not null default 'unknown' check (consent_marketing in ('unknown','granted','withdrawn')),
  consent_source text,
  consent_at timestamptz,
  external_source text,
  external_id text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists pulse_contacts_external_uq on public.pulse_contacts(external_source, external_id) where external_id is not null;
create unique index if not exists pulse_contacts_email_uq on public.pulse_contacts(lower(email)) where email is not null;
create index if not exists pulse_contacts_account_idx on public.pulse_contacts(account_id);

create table if not exists public.pulse_opportunities (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  account_id uuid not null references public.pulse_accounts(id),
  contact_id uuid references public.pulse_contacts(id) on delete set null,
  offer_id text not null references public.pulse_offers(id),
  pipeline text not null check (pipeline in ('acquisition','recruiting','agency','partner','other')),
  stage text not null default 'new' check (stage in ('new','workshop','booked','held','won','lost')),
  source text not null default 'unknown' check (source in ('meta_ads','organic','youtube','referral','partner','workshop','outbound','database','event','google','unknown','other')),
  source_detail text,
  owner_person_id uuid references public.pulse_people(id),
  quoted_amount numeric(12,2) check (quoted_amount is null or quoted_amount >= 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  call_at timestamptz,
  no_shows int not null default 0 check (no_shows >= 0),
  next_step text,
  next_step_due date,
  lost_reason text,
  closed_at timestamptz,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index if not exists pulse_opps_owner_idx on public.pulse_opportunities(owner_person_id, stage);
create index if not exists pulse_opps_account_idx on public.pulse_opportunities(account_id);

create table if not exists public.pulse_opportunity_events (
  id bigint generated always as identity primary key,
  opportunity_id uuid not null references public.pulse_opportunities(id) on delete cascade,
  kind text not null check (kind in ('created','stage','no_show','reopened')),
  from_stage text,
  to_stage text,
  note text,
  actor_person_id uuid references public.pulse_people(id),
  created_at timestamptz not null default now()
);
create index if not exists pulse_opp_events_idx on public.pulse_opportunity_events(opportunity_id, created_at);

-- What was sold. The price is a snapshot and never changes after the sale.
create table if not exists public.pulse_engagements (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.pulse_accounts(id),
  opportunity_id uuid unique references public.pulse_opportunities(id),
  offer_id text not null references public.pulse_offers(id),
  offer_version_id uuid references public.pulse_offer_versions(id),
  sold_amount numeric(12,2) not null check (sold_amount >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  billing text not null check (billing in ('one_time','monthly','annual','usage','production')),
  catalog_price_at_sale numeric(12,2),
  catalog_status_at_sale text,
  start_date date not null,
  status text not null default 'onboarding' check (status in ('onboarding','active','paused','cancelled','completed')),
  success_person_id uuid references public.pulse_people(id),
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pulse_engagements_account_idx on public.pulse_engagements(account_id);

-- Money the team says it collected. Counts only once a founder confirms it.
create table if not exists public.pulse_collections (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.pulse_accounts(id),
  engagement_id uuid references public.pulse_engagements(id),
  opportunity_id uuid references public.pulse_opportunities(id),
  amount numeric(12,2) not null check (amount > 0),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  received_on date not null,
  method text check (method in ('card','bank_transfer','etransfer','cheque','cash','other')),
  reference text,
  note text,
  status text not null default 'unconfirmed' check (status in ('unconfirmed','confirmed','rejected')),
  entered_by uuid references public.pulse_people(id),
  decided_by uuid references public.pulse_people(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index if not exists pulse_collections_account_idx on public.pulse_collections(account_id);
create index if not exists pulse_collections_status_idx on public.pulse_collections(status, created_at);

-- Onboarding checklists created when a deal is won.
create table if not exists public.pulse_delivery_templates (
  offer_id text primary key,  -- an offer id, or '_generic' for offers without their own checklist
  name text not null,
  steps jsonb not null,  -- [{title, owner, offset_days, required, description}]
  updated_at timestamptz not null default now()
);

alter table public.pulse_tasks add column if not exists account_id uuid references public.pulse_accounts(id);
alter table public.pulse_tasks add column if not exists engagement_id uuid references public.pulse_engagements(id);
alter table public.pulse_tasks add column if not exists step_kind text;
create index if not exists pulse_tasks_account_idx on public.pulse_tasks(account_id);
create index if not exists pulse_tasks_engagement_idx on public.pulse_tasks(engagement_id);

create sequence if not exists pulse_private.deal_key_seq;
create sequence if not exists pulse_private.onboarding_key_seq;

-- ================================================================ access helpers

create or replace function pulse_private.can_sell() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(pulse_private.my_role() in ('founder','sales','member_success','marketing'), false)
$$;

-- A person may see a customer if they're a founder, its sales or success owner,
-- own one of its deals, or own a task for it.
create or replace function pulse_private.can_see_account(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder() or exists (
    select 1 from public.pulse_accounts a
     where a.id = p_account and pulse_private.is_member()
       and (a.owner_person_id = pulse_private.current_person_id()
         or a.success_person_id = pulse_private.current_person_id()
         or exists (select 1 from public.pulse_opportunities o where o.account_id = a.id and o.owner_person_id = pulse_private.current_person_id())
         or exists (select 1 from public.pulse_tasks t where t.account_id = a.id and t.owner_person_id = pulse_private.current_person_id())))
$$;

create or replace function pulse_private.can_edit_account(p_account uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder() or exists (
    select 1 from public.pulse_accounts a
     where a.id = p_account and pulse_private.is_member()
       and (a.owner_person_id = pulse_private.current_person_id() or a.success_person_id = pulse_private.current_person_id()))
$$;

-- ================================================================ guards

drop trigger if exists pulse_accounts_touch on public.pulse_accounts;
create trigger pulse_accounts_touch before update on public.pulse_accounts for each row execute function pulse_private.touch_updated_at();
drop trigger if exists pulse_contacts_touch on public.pulse_contacts;
create trigger pulse_contacts_touch before update on public.pulse_contacts for each row execute function pulse_private.touch_updated_at();
drop trigger if exists pulse_engagements_touch on public.pulse_engagements;
create trigger pulse_engagements_touch before update on public.pulse_engagements for each row execute function pulse_private.touch_updated_at();

create or replace function pulse_private.account_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- pulse.win_exec: the win RPC may set the success owner as part of recording a sale.
  if auth.uid() is not null and not pulse_private.is_founder() and coalesce(current_setting('pulse.win_exec', true), '') <> 'on' then
    if tg_op = 'INSERT' then
      -- Non-founders own what they add.
      if new.owner_person_id is null then new.owner_person_id := pulse_private.current_person_id(); end if;
      if new.owner_person_id is distinct from pulse_private.current_person_id()
         and new.success_person_id is distinct from pulse_private.current_person_id() then
        raise exception 'You can only add customers assigned to you' using errcode = 'P0001';
      end if;
    elsif new.owner_person_id is distinct from old.owner_person_id or new.success_person_id is distinct from old.success_person_id then
      raise exception 'Only founders can reassign a customer' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists pulse_accounts_guard on public.pulse_accounts;
create trigger pulse_accounts_guard before insert or update on public.pulse_accounts for each row execute function pulse_private.account_guard();

create or replace function pulse_private.contact_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Consent changes are timestamped; withdrawn consent can't silently flip back without a source.
  if tg_op = 'INSERT' or new.consent_marketing is distinct from old.consent_marketing then
    if new.consent_marketing = 'granted' and coalesce(btrim(new.consent_source), '') = '' then
      raise exception 'Say where marketing consent came from' using errcode = 'P0001';
    end if;
    new.consent_at := case when new.consent_marketing = 'unknown' then null else now() end;
  end if;
  if new.email is not null then new.email := lower(btrim(new.email)); end if;
  return new;
end $$;
drop trigger if exists pulse_contacts_guard on public.pulse_contacts;
create trigger pulse_contacts_guard before insert or update on public.pulse_contacts for each row execute function pulse_private.contact_guard();

create or replace function pulse_private.opportunity_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_business text;
begin
  select o.business_id into v_business from public.pulse_offers o where o.id = new.offer_id;
  if v_business = 'CONQUER' then
    raise exception 'Mortgage (Conquer) pipeline stays out of PULSE; no borrower data here' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    if new.stage in ('won','lost') then
      raise exception 'New deals start open; close them from the deal page' using errcode = 'P0001';
    end if;
    if auth.uid() is not null and not pulse_private.is_founder() then
      if new.owner_person_id is null then new.owner_person_id := pulse_private.current_person_id(); end if;
      if new.owner_person_id is distinct from pulse_private.current_person_id() then
        raise exception 'You can only add deals assigned to you' using errcode = 'P0001';
      end if;
    end if;
    return new;
  end if;

  if new.key is distinct from old.key or new.account_id is distinct from old.account_id then
    raise exception 'A deal''s ID and customer cannot change' using errcode = 'P0001';
  end if;
  if auth.uid() is not null and new.owner_person_id is distinct from old.owner_person_id and not pulse_private.is_founder() then
    raise exception 'Only founders can reassign a deal' using errcode = 'P0001';
  end if;
  if new.stage is distinct from old.stage then
    if new.stage = 'won' and coalesce(current_setting('pulse.win_exec', true), '') <> 'on' then
      raise exception 'Use "Mark won" so the sale and onboarding are recorded together' using errcode = 'P0001';
    end if;
    if old.stage = 'won' then
      raise exception 'A won deal can''t be reopened; its sale is on record' using errcode = 'P0001';
    end if;
    if new.stage = 'lost' and coalesce(btrim(new.lost_reason), '') = '' then
      raise exception 'Say why the deal was lost' using errcode = 'P0001';
    end if;
    if new.stage = 'booked' and new.call_at is null then
      raise exception 'Add the call date and time' using errcode = 'P0001';
    end if;
    new.closed_at := case when new.stage in ('won','lost') then now() else null end;
    if new.stage not in ('lost') then new.lost_reason := null; end if;
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pulse_opportunities_guard on public.pulse_opportunities;
create trigger pulse_opportunities_guard before insert or update on public.pulse_opportunities for each row execute function pulse_private.opportunity_guard();

-- Stage history (append-only), plus notifications.
create or replace function pulse_private.opportunity_history() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_label text;
begin
  select new.key || ' · ' || a.name into v_label from public.pulse_accounts a where a.id = new.account_id;
  if tg_op = 'INSERT' then
    insert into public.pulse_opportunity_events(opportunity_id, kind, to_stage, actor_person_id)
    values (new.id, 'created', new.stage, pulse_private.current_person_id());
    perform pulse_private.notify(new.owner_person_id, 'deal_assigned', 'New deal for you: ' || v_label, null,
      '/sales/' || new.id, 'opportunity', new.id::text, 'deal_assigned:' || new.id || ':' || coalesce(new.owner_person_id::text, ''));
    return new;
  end if;
  if new.stage is distinct from old.stage then
    insert into public.pulse_opportunity_events(opportunity_id, kind, from_stage, to_stage, note, actor_person_id)
    values (new.id, case when old.stage = 'lost' then 'reopened' else 'stage' end, old.stage, new.stage,
            case when new.stage = 'lost' then new.lost_reason end, pulse_private.current_person_id());
  end if;
  if new.no_shows > old.no_shows then
    insert into public.pulse_opportunity_events(opportunity_id, kind, from_stage, to_stage, note, actor_person_id)
    values (new.id, 'no_show', old.stage, new.stage, 'Prospect missed the call', pulse_private.current_person_id());
  end if;
  if new.owner_person_id is distinct from old.owner_person_id then
    perform pulse_private.notify(new.owner_person_id, 'deal_assigned', 'Deal assigned to you: ' || v_label, null,
      '/sales/' || new.id, 'opportunity', new.id::text, 'deal_assigned:' || new.id || ':' || coalesce(new.owner_person_id::text, '') || ':' || new.version);
  end if;
  if new.stage = 'won' and old.stage <> 'won' then
    for r in select p.id from public.pulse_people p where p.role = 'founder' and p.status = 'active' loop
      perform pulse_private.notify(r.id, 'deal_won', 'Won: ' || v_label, 'Onboarding has started. Confirm payment when it arrives.',
        '/sales/' || new.id, 'opportunity', new.id::text, 'deal_won:' || new.id || ':' || r.id);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists pulse_opportunities_history on public.pulse_opportunities;
create trigger pulse_opportunities_history after insert or update on public.pulse_opportunities for each row execute function pulse_private.opportunity_history();

drop trigger if exists pulse_opp_events_immutable on public.pulse_opportunity_events;
create trigger pulse_opp_events_immutable before update or delete on public.pulse_opportunity_events
  for each row execute function pulse_private.block_mutation();

-- The sold price is a contract: it never changes.
create or replace function pulse_private.engagement_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sold_amount is distinct from old.sold_amount or new.currency is distinct from old.currency
     or new.billing is distinct from old.billing or new.offer_id is distinct from old.offer_id
     or new.offer_version_id is distinct from old.offer_version_id or new.account_id is distinct from old.account_id
     or new.opportunity_id is distinct from old.opportunity_id or new.catalog_price_at_sale is distinct from old.catalog_price_at_sale then
    raise exception 'The sold price and terms are on record and can''t be edited' using errcode = 'P0001';
  end if;
  if auth.uid() is not null and new.success_person_id is distinct from old.success_person_id and not pulse_private.is_founder() then
    raise exception 'Only founders can reassign an engagement' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_engagements_guard on public.pulse_engagements;
create trigger pulse_engagements_guard before update on public.pulse_engagements for each row execute function pulse_private.engagement_guard();

create or replace function pulse_private.collection_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if tg_op = 'INSERT' then
    new.entered_by := pulse_private.current_person_id();
    if coalesce(current_setting('pulse.collection_exec', true), '') <> 'on' then
      new.status := 'unconfirmed'; new.decided_by := null; new.decided_at := null; new.decision_note := null;
    end if;
    return new;
  end if;
  if old.status <> 'unconfirmed' then
    raise exception 'This payment has already been decided' using errcode = 'P0001';
  end if;
  if coalesce(current_setting('pulse.collection_exec', true), '') <> 'on' then
    raise exception 'Payments are confirmed or rejected by a founder' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_collections_guard on public.pulse_collections;
create trigger pulse_collections_guard before insert or update on public.pulse_collections for each row execute function pulse_private.collection_guard();

create or replace function pulse_private.collection_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_name text;
begin
  select a.name into v_name from public.pulse_accounts a where a.id = new.account_id;
  if tg_op = 'INSERT' and new.status = 'unconfirmed' then
    for r in select p.id from public.pulse_people p where p.role = 'founder' and p.status = 'active' loop
      perform pulse_private.notify(r.id, 'payment_to_confirm', 'Payment to confirm: ' || v_name, null,
        '/approvals', 'collection', new.id::text, 'payment_to_confirm:' || new.id || ':' || r.id);
    end loop;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform pulse_private.notify(new.entered_by, 'payment_' || new.status,
      'Payment ' || new.status || ': ' || v_name, new.decision_note,
      '/customers/' || new.account_id, 'collection', new.id::text, 'payment_decided:' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists pulse_collections_notify on public.pulse_collections;
create trigger pulse_collections_notify after insert or update on public.pulse_collections for each row execute function pulse_private.collection_notify();

-- Audit trail (customer PII changes are founder-visible only).
drop trigger if exists pulse_accounts_audit on public.pulse_accounts;
create trigger pulse_accounts_audit after insert or update on public.pulse_accounts for each row execute function pulse_private.audit('account', 'true');
drop trigger if exists pulse_contacts_audit on public.pulse_contacts;
create trigger pulse_contacts_audit after insert or update on public.pulse_contacts for each row execute function pulse_private.audit('contact', 'true');
drop trigger if exists pulse_opportunities_audit on public.pulse_opportunities;
create trigger pulse_opportunities_audit after insert or update on public.pulse_opportunities for each row execute function pulse_private.audit('opportunity', 'true');
drop trigger if exists pulse_engagements_audit on public.pulse_engagements;
create trigger pulse_engagements_audit after insert or update on public.pulse_engagements for each row execute function pulse_private.audit('engagement', 'true');
drop trigger if exists pulse_collections_audit on public.pulse_collections;
create trigger pulse_collections_audit after insert or update on public.pulse_collections for each row execute function pulse_private.audit('collection', 'true');

-- ================================================================ RPCs

-- Mark a deal won: records the sale at a fixed price, starts the onboarding checklist.
create or replace function public.pulse_win_opportunity(p_opportunity_id uuid, p_amount numeric, p_start_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  o record;
  v_offer record;
  v_ver_id uuid;
  v_ver_price numeric;
  v_ver_status text;
  v_account record;
  v_eng uuid;
  v_tpl jsonb;
  s jsonb;
  i int := 0;
  v_owner uuid;
  v_task uuid;
  v_prev uuid;
  v_first uuid;
  v_label text;
  r record;
begin
  if v_me is null then raise exception 'Not a PULSE member' using errcode = '42501'; end if;
  select * into o from public.pulse_opportunities where id = p_opportunity_id for update;
  if not found then raise exception 'Deal not found' using errcode = 'P0001'; end if;
  if not (pulse_private.is_founder() or o.owner_person_id = v_me) then
    raise exception 'Only the deal owner or a founder can mark it won' using errcode = '42501';
  end if;
  if o.stage in ('won','lost') then raise exception 'This deal is already closed' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Enter the sold price' using errcode = 'P0001'; end if;
  if p_start_date is null then raise exception 'Enter the start date' using errcode = 'P0001'; end if;

  select * into v_offer from public.pulse_offers where id = o.offer_id;
  select * into v_account from public.pulse_accounts where id = o.account_id;
  -- Catalog price for the record: the approved version in effect on the start date, else the latest proposal.
  select v.id, v.price_usd, v.approval_status into v_ver_id, v_ver_price, v_ver_status from public.pulse_offer_versions v
   where v.offer_id = o.offer_id and v.approval_status = 'approved' and v.effective_date <= p_start_date
   order by v.effective_date desc, v.version desc limit 1;
  if v_ver_id is null then
    select v.id, v.price_usd, v.approval_status into v_ver_id, v_ver_price, v_ver_status
      from public.pulse_offer_versions v where v.offer_id = o.offer_id order by v.version desc limit 1;
  end if;

  perform set_config('pulse.win_exec', 'on', true);
  update public.pulse_opportunities set stage = 'won', quoted_amount = coalesce(quoted_amount, p_amount) where id = o.id;
  -- A win makes a prospect a customer and gives them a member success owner if they had none.
  update public.pulse_accounts
     set status = case when status = 'prospect' then 'customer' else status end,
         success_person_id = coalesce(success_person_id,
           (select p.id from public.pulse_people p where p.role = 'member_success' and p.status <> 'revoked' order by p.name limit 1))
   where id = o.account_id;
  perform set_config('pulse.win_exec', '', true);

  insert into public.pulse_engagements(account_id, opportunity_id, offer_id, offer_version_id, sold_amount, currency, billing,
    catalog_price_at_sale, catalog_status_at_sale, start_date, success_person_id, created_by)
  values (o.account_id, o.id, o.offer_id, v_ver_id, round(p_amount, 2), o.currency, v_offer.billing,
    v_ver_price, v_ver_status, p_start_date,
    coalesce(v_account.success_person_id, (select p.id from public.pulse_people p where p.role = 'member_success' and p.status <> 'revoked' order by p.name limit 1)),
    v_me)
  returning id into v_eng;

  -- Onboarding checklist: offer-specific template, else the generic one.
  select steps into v_tpl from public.pulse_delivery_templates where offer_id = o.offer_id;
  if v_tpl is null then select steps into v_tpl from public.pulse_delivery_templates where offer_id = '_generic'; end if;
  v_label := v_account.name;
  for s in select * from jsonb_array_elements(coalesce(v_tpl, '[]'::jsonb)) loop
    i := i + 1;
    v_owner := case s ->> 'owner'
      when 'deal_owner' then o.owner_person_id
      when 'success' then coalesce(v_account.success_person_id,
        (select p.id from public.pulse_people p where p.role = 'member_success' and p.status <> 'revoked' order by p.name limit 1))
      when 'offer_owner' then v_offer.owner_person_id
      when 'finance' then coalesce(
        (select p.id from public.pulse_people p where p.role = 'founder' and p.status <> 'revoked' and p.title ilike '%COO%' limit 1),
        (select p.id from public.pulse_people p where p.role = 'founder' and p.status <> 'revoked' order by p.name limit 1))
      else (select p.id from public.pulse_people p where p.role::text = s ->> 'owner' and p.status <> 'revoked' order by p.name limit 1)
    end;
    insert into public.pulse_tasks(key, title, description, business_id, offer_id, owner_person_id, due_date, required,
      source, created_by, account_id, engagement_id, step_kind)
    values ('ON-' || lpad(nextval('pulse_private.onboarding_key_seq')::text, 3, '0'),
      (s ->> 'title') || ' · ' || v_label, s ->> 'description', v_offer.business_id, o.offer_id, coalesce(v_owner, o.owner_person_id),
      p_start_date + coalesce((s ->> 'offset_days')::int, 0), coalesce((s ->> 'required')::boolean, true),
      'Onboarding · ' || o.key, v_me, o.account_id, v_eng, s ->> 'kind')
    returning id into v_task;
    if v_prev is not null then
      insert into public.pulse_task_dependencies(task_id, depends_on_id, kind) values (v_task, v_prev, 'hard');
    end if;
    if v_first is null then v_first := v_task; end if;
    v_prev := v_task;
  end loop;

  -- One heads-up per person with new onboarding work.
  for r in select distinct t.owner_person_id as pid from public.pulse_tasks t where t.engagement_id = v_eng loop
    perform pulse_private.notify(r.pid, 'onboarding_started', 'New onboarding: ' || v_label,
      'You have steps in the ' || v_offer.name || ' onboarding checklist.', '/customers/' || o.account_id || '?tab=delivery',
      'engagement', v_eng::text, 'onboarding:' || v_eng || ':' || r.pid);
  end loop;
  return v_eng;
end $$;

-- Founder confirms or rejects a recorded payment. Confirming completes the "payment confirmed" onboarding step.
create or replace function public.pulse_decide_collection(p_collection_id uuid, p_decision text, p_note text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  c record;
  v_me uuid := pulse_private.current_person_id();
begin
  if not pulse_private.is_founder_mfa() then
    raise exception 'Only a founder with two-factor sign-in can confirm payments' using errcode = '42501';
  end if;
  if p_decision not in ('confirm','reject') then raise exception 'Unknown decision' using errcode = 'P0001'; end if;
  if p_decision = 'reject' and coalesce(btrim(p_note), '') = '' then
    raise exception 'Say why the payment is rejected' using errcode = 'P0001';
  end if;
  select * into c from public.pulse_collections where id = p_collection_id for update;
  if not found then raise exception 'Payment not found' using errcode = 'P0001'; end if;
  perform set_config('pulse.collection_exec', 'on', true);
  update public.pulse_collections
     set status = case when p_decision = 'confirm' then 'confirmed' else 'rejected' end,
         decided_by = v_me, decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = c.id;
  perform set_config('pulse.collection_exec', '', true);
  if p_decision = 'confirm' and c.engagement_id is not null then
    update public.pulse_tasks
       set state = 'done', evidence = 'Payment confirmed in PULSE' || coalesce(' · ref ' || c.reference, '') || ' (' || c.received_on || ')'
     where engagement_id = c.engagement_id and step_kind = 'payment' and state not in ('done','cancelled');
  end if;
  return case when p_decision = 'confirm' then 'confirmed' else 'rejected' end;
end $$;

-- Spreadsheet import: one row per contact. Idempotent on (source, external id) and on email.
create or replace function public.pulse_import_contacts(p_rows jsonb, p_source text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  r_row jsonb;
  v_me uuid := pulse_private.current_person_id();
  v_created int := 0; v_skipped int := 0; v_errors jsonb := '[]'::jsonb;
  v_account uuid;
  v_ext text; v_email text; v_name text; v_org text;
  n int := 0;
begin
  if not pulse_private.can_sell() then raise exception 'Your role can''t add customers' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 5000 then
    raise exception 'Upload up to 5,000 rows at a time' using errcode = 'P0001';
  end if;
  for r_row in select * from jsonb_array_elements(p_rows) loop
    n := n + 1;
    v_name := nullif(btrim(coalesce(r_row ->> 'full_name', '')), '');
    v_email := nullif(lower(btrim(coalesce(r_row ->> 'email', ''))), '');
    v_org := nullif(btrim(coalesce(r_row ->> 'organization', '')), '');
    v_ext := coalesce(nullif(btrim(coalesce(r_row ->> 'external_id', '')), ''), v_email);
    if v_name is null then
      v_errors := v_errors || jsonb_build_object('row', n, 'error', 'Missing name'); continue;
    end if;
    if exists (select 1 from public.pulse_contacts c
                where (v_email is not null and lower(c.email) = v_email)
                   or (v_ext is not null and c.external_source = p_source and c.external_id = v_ext)) then
      v_skipped := v_skipped + 1; continue;
    end if;
    begin
      insert into public.pulse_accounts(name, kind, status, owner_person_id, region, country, notes, external_source, external_id, created_by)
      values (coalesce(v_org, v_name),
              case when r_row ->> 'kind' in ('individual','team','brokerage','agency','other') then r_row ->> 'kind'
                   when v_org is not null then 'team' else 'individual' end,
              case when r_row ->> 'status' in ('prospect','customer','former') then r_row ->> 'status' else 'prospect' end,
              case when pulse_private.is_founder() then nullif(r_row ->> 'owner_person_id', '')::uuid else v_me end,
              nullif(btrim(coalesce(r_row ->> 'region', '')), ''),
              case when upper(btrim(coalesce(r_row ->> 'country', ''))) ~ '^[A-Z]{2}$' then upper(btrim(r_row ->> 'country')) end,
              nullif(btrim(coalesce(r_row ->> 'notes', '')), ''), p_source, v_ext, v_me)
      returning id into v_account;
      insert into public.pulse_contacts(account_id, full_name, email, phone, role_title, is_primary, external_source, external_id, created_by)
      values (v_account, v_name, v_email, nullif(btrim(coalesce(r_row ->> 'phone', '')), ''),
              nullif(btrim(coalesce(r_row ->> 'role_title', '')), ''), true, p_source, v_ext, v_me);
      v_created := v_created + 1;
    exception
      when unique_violation then v_skipped := v_skipped + 1;
      when others then v_errors := v_errors || jsonb_build_object('row', n, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', v_created, 'skipped', v_skipped, 'errors', v_errors);
end $$;

-- Next deal key (D-001 …), readable and stable.
create or replace function public.pulse_next_deal_key() returns text
language sql security definer set search_path = '' as $$
  select 'D-' || lpad(nextval('pulse_private.deal_key_seq')::text, 3, '0')
$$;

-- ================================================================ row-level security

do $$
declare t text;
begin
  foreach t in array array['pulse_accounts','pulse_contacts','pulse_opportunities','pulse_opportunity_events',
                           'pulse_engagements','pulse_collections','pulse_delivery_templates']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
  end loop;
end $$;

grant select, insert on public.pulse_accounts to authenticated;
grant update (name, kind, status, health, owner_person_id, success_person_id, website, region, country, notes) on public.pulse_accounts to authenticated;
drop policy if exists scoped_read on public.pulse_accounts;
create policy scoped_read on public.pulse_accounts for select to authenticated
  using (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id()
         or success_person_id = pulse_private.current_person_id() or pulse_private.can_see_account(id));
drop policy if exists seller_insert on public.pulse_accounts;
create policy seller_insert on public.pulse_accounts for insert to authenticated
  with check (pulse_private.can_sell() and created_by = pulse_private.current_person_id());
drop policy if exists owner_update on public.pulse_accounts;
create policy owner_update on public.pulse_accounts for update to authenticated
  using (pulse_private.can_edit_account(id)) with check (pulse_private.can_edit_account(id));

grant select, insert, delete on public.pulse_contacts to authenticated;
grant update (full_name, email, phone, role_title, is_primary, consent_marketing, consent_source) on public.pulse_contacts to authenticated;
drop policy if exists scoped_read on public.pulse_contacts;
create policy scoped_read on public.pulse_contacts for select to authenticated using (pulse_private.can_see_account(account_id));
drop policy if exists owner_write on public.pulse_contacts;
create policy owner_write on public.pulse_contacts for insert to authenticated
  with check (pulse_private.can_edit_account(account_id) and created_by = pulse_private.current_person_id());
drop policy if exists owner_update on public.pulse_contacts;
create policy owner_update on public.pulse_contacts for update to authenticated
  using (pulse_private.can_edit_account(account_id)) with check (pulse_private.can_edit_account(account_id));
drop policy if exists owner_delete on public.pulse_contacts;
create policy owner_delete on public.pulse_contacts for delete to authenticated using (pulse_private.can_edit_account(account_id));

grant select, insert on public.pulse_opportunities to authenticated;
grant update (contact_id, offer_id, pipeline, stage, source, source_detail, owner_person_id, quoted_amount, currency,
  call_at, no_shows, next_step, next_step_due, lost_reason) on public.pulse_opportunities to authenticated;
drop policy if exists scoped_read on public.pulse_opportunities;
create policy scoped_read on public.pulse_opportunities for select to authenticated
  using (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id() or pulse_private.can_see_account(account_id));
drop policy if exists seller_insert on public.pulse_opportunities;
create policy seller_insert on public.pulse_opportunities for insert to authenticated
  with check (pulse_private.can_sell() and created_by = pulse_private.current_person_id() and pulse_private.can_see_account(account_id));
drop policy if exists owner_update on public.pulse_opportunities;
create policy owner_update on public.pulse_opportunities for update to authenticated
  using (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
  with check (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id());

grant select on public.pulse_opportunity_events to authenticated;
drop policy if exists scoped_read on public.pulse_opportunity_events;
create policy scoped_read on public.pulse_opportunity_events for select to authenticated
  using (exists (select 1 from public.pulse_opportunities o where o.id = opportunity_id));

grant select on public.pulse_engagements to authenticated;
grant update (status, success_person_id) on public.pulse_engagements to authenticated;
drop policy if exists scoped_read on public.pulse_engagements;
create policy scoped_read on public.pulse_engagements for select to authenticated using (pulse_private.can_see_account(account_id));
drop policy if exists owner_update on public.pulse_engagements;
create policy owner_update on public.pulse_engagements for update to authenticated
  using (pulse_private.is_founder() or success_person_id = pulse_private.current_person_id())
  with check (pulse_private.is_founder() or success_person_id = pulse_private.current_person_id());

grant select, insert on public.pulse_collections to authenticated;
drop policy if exists scoped_read on public.pulse_collections;
create policy scoped_read on public.pulse_collections for select to authenticated
  using (pulse_private.is_founder_mfa() or entered_by = pulse_private.current_person_id()
         or (pulse_private.can_see_account(account_id) and pulse_private.my_role() in ('sales','member_success')));
drop policy if exists seller_insert on public.pulse_collections;
create policy seller_insert on public.pulse_collections for insert to authenticated
  with check (pulse_private.can_sell() and pulse_private.can_see_account(account_id));

grant select on public.pulse_delivery_templates to authenticated;
drop policy if exists member_read on public.pulse_delivery_templates;
create policy member_read on public.pulse_delivery_templates for select to authenticated using (pulse_private.is_member());

-- Activity on deals is visible to whoever can see the deal (stage history lives in pulse_opportunity_events).

revoke execute on function public.pulse_win_opportunity(uuid, numeric, date) from public, anon;
revoke execute on function public.pulse_decide_collection(uuid, text, text) from public, anon;
revoke execute on function public.pulse_import_contacts(jsonb, text) from public, anon;
revoke execute on function public.pulse_next_deal_key() from public, anon;
grant execute on function public.pulse_win_opportunity(uuid, numeric, date) to authenticated;
grant execute on function public.pulse_decide_collection(uuid, text, text) to authenticated;
grant execute on function public.pulse_import_contacts(jsonb, text) to authenticated;
grant execute on function public.pulse_next_deal_key() to authenticated;
revoke execute on all functions in schema pulse_private from public, anon;
grant execute on all functions in schema pulse_private to authenticated;
revoke usage on all sequences in schema pulse_private from public, anon, authenticated;

-- ================================================================ onboarding templates (from the operating manual §7)

insert into public.pulse_delivery_templates(offer_id, name, steps) values
('TLD-ACQ', 'Acquisition implementation', '[
  {"kind":"payment","title":"Confirm payment received","owner":"finance","offset_days":0,"description":"Completes automatically when a founder confirms the payment in PULSE."},
  {"title":"Assign implementation owner and check capacity","owner":"success","offset_days":1},
  {"title":"Intake call and client-owned account access (Meta, GHL)","owner":"success","offset_days":3},
  {"title":"Install GHL snapshot, CRM and workflows","owner":"marketing","offset_days":7},
  {"title":"Verify account setup and tracking","owner":"technology","offset_days":9},
  {"title":"Launch creative and campaign","owner":"marketing","offset_days":12,"description":"Record the first launch date as evidence."},
  {"title":"Handoff and QA","owner":"success","offset_days":14},
  {"title":"Orientation session","owner":"success","offset_days":15},
  {"title":"30-day membership review","owner":"success","offset_days":45,"description":"Offer Acquisition Coaching only if it fits; record health."}
]'::jsonb),
('TLD-REC', 'Recruiting implementation', '[
  {"kind":"payment","title":"Confirm payment received","owner":"finance","offset_days":0,"description":"Completes automatically when a founder confirms the payment in PULSE."},
  {"title":"Audit current brand and recruiting pipeline","owner":"marketing","offset_days":3},
  {"title":"Define ideal agent, value proposition and approvals","owner":"deal_owner","offset_days":7},
  {"title":"Recruiting snapshot and tracking","owner":"technology","offset_days":10},
  {"title":"Launch recruiting creative","owner":"marketing","offset_days":14},
  {"title":"Follow-up and metrics check","owner":"success","offset_days":21},
  {"title":"Start coaching cadence","owner":"success","offset_days":30},
  {"title":"Partner assessment (optional)","owner":"founder","offset_days":45,"required":false}
]'::jsonb),
('TLD-EXP', 'Express launch', '[
  {"kind":"payment","title":"Confirm payment received","owner":"finance","offset_days":0,"description":"Completes automatically when a founder confirms the payment in PULSE."},
  {"title":"60-minute Meta launch session","owner":"marketing","offset_days":3},
  {"title":"Follow-up: Acquisition upgrade window (60 days)","owner":"deal_owner","offset_days":30,"description":"Express fee credits toward Acquisition if upgraded within 60 days."}
]'::jsonb)
on conflict (offer_id) do nothing;

-- Generic checklist for offers without their own template.
insert into public.pulse_delivery_templates(offer_id, name, steps) values
('_generic', 'Standard onboarding', '[
  {"kind":"payment","title":"Confirm payment received","owner":"finance","offset_days":0,"description":"Completes automatically when a founder confirms the payment in PULSE."},
  {"title":"Kickoff and intake","owner":"success","offset_days":3},
  {"title":"Deliver the agreed scope","owner":"offer_owner","offset_days":14},
  {"title":"30-day review","owner":"success","offset_days":30}
]'::jsonb)
on conflict (offer_id) do nothing;
