-- PULSE HQ core schema.
-- Lives in the shared "Pulse" Supabase project next to KeyOps tables; every
-- PULSE relation is prefixed pulse_ and is default-deny: a signed-in user sees
-- nothing until a founder grants them an active PULSE membership.

create schema if not exists pulse_private;
revoke all on schema pulse_private from public, anon;
grant usage on schema pulse_private to authenticated;

-- ---------------------------------------------------------------- enums
do $$ begin
  create type public.pulse_role as enum ('founder','marketing','technology','sales','member_success','viewer');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.pulse_task_state as enum ('planned','in_progress','blocked','done','cancelled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.pulse_priority as enum ('low','normal','high','critical');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.pulse_approval_status as enum ('pending','approved','rejected','expired','executed','failed');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- organization
create table if not exists public.pulse_businesses (
  id text primary key,
  name text not null,
  short_name text not null,
  color text not null,
  role_summary text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_people (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  role public.pulse_role not null,
  title text,
  email text,
  user_id uuid unique references auth.users(id) on delete set null,
  status text not null default 'template' check (status in ('template','invited','active','revoked')),
  business_scope text[] not null default '{}',
  capacity_hours_week int,
  accountability text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pulse_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  person_id uuid not null references public.pulse_people(id) on delete cascade,
  role public.pulse_role not null,
  status text not null default 'pending' check (status in ('pending','claimed','revoked')),
  invited_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);
create unique index if not exists pulse_invites_one_pending on public.pulse_invites (lower(email)) where status = 'pending';

-- Founder-only compensation, separate from team profiles.
create table if not exists public.pulse_compensation (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.pulse_people(id) on delete cascade,
  kind text not null,
  amount numeric(14,2),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  basis text,
  status text not null default 'confirmed' check (status in ('confirmed','assumed','proposed')),
  effective_date date,
  note text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- access helpers
create or replace function pulse_private.current_person_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.pulse_people p
  where p.user_id = auth.uid() and p.status = 'active'
$$;

create or replace function pulse_private.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pulse_people p where p.user_id = auth.uid() and p.status = 'active')
$$;

create or replace function pulse_private.is_founder() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pulse_people p
                 where p.user_id = auth.uid() and p.status = 'active' and p.role = 'founder')
$$;

-- Founder privileges (finance, approvals, admin) require an MFA-verified session.
create or replace function pulse_private.is_founder_mfa() returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder() and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

create or replace function pulse_private.my_role() returns public.pulse_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.pulse_people p where p.user_id = auth.uid() and p.status = 'active'
$$;

grant execute on all functions in schema pulse_private to authenticated;

-- ---------------------------------------------------------------- offers
create table if not exists public.pulse_offers (
  id text primary key,
  business_id text not null references public.pulse_businesses(id),
  name text not null,
  billing text not null check (billing in ('one_time','monthly','annual','usage','production')),
  lifecycle text not null,
  icp text,
  deliverables text,
  owner_person_id uuid references public.pulse_people(id),
  sort int not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pulse_offer_versions (
  id uuid primary key default gen_random_uuid(),
  offer_id text not null references public.pulse_offers(id),
  version int not null,
  price_usd numeric(12,2),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  billing text not null check (billing in ('one_time','monthly','annual','usage','production')),
  effective_date date not null,
  approval_status text not null default 'draft' check (approval_status in ('draft','pending','approved','rejected','superseded')),
  approved_by uuid references public.pulse_people(id),
  approved_at timestamptz,
  note text,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  unique (offer_id, version)
);

-- Ascension / upsell / credit relationships drawn on the Ecosystem map.
create table if not exists public.pulse_offer_routes (
  id uuid primary key default gen_random_uuid(),
  from_offer_id text not null references public.pulse_offers(id),
  to_offer_id text not null references public.pulse_offers(id),
  kind text not null check (kind in ('ascension','upsell','credit','feeds','tooling')),
  label text not null,
  rule text,
  unique (from_offer_id, to_offer_id, kind)
);

-- ---------------------------------------------------------------- work
create table if not exists public.pulse_projects (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  name text not null,
  business_id text references public.pulse_businesses(id),
  owner_person_id uuid references public.pulse_people(id),
  status text not null default 'planned' check (status in ('planned','active','at_risk','done','archived')),
  description text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_milestones (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  project_id uuid references public.pulse_projects(id),
  name text not null,
  due_date date,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_tasks (
  id uuid primary key default gen_random_uuid(),
  key text unique,
  title text not null check (length(btrim(title)) > 0),
  description text,
  project_id uuid references public.pulse_projects(id),
  milestone_id uuid references public.pulse_milestones(id),
  business_id text references public.pulse_businesses(id),
  offer_id text references public.pulse_offers(id),
  owner_person_id uuid references public.pulse_people(id),
  due_date date,
  state public.pulse_task_state not null default 'planned',
  priority public.pulse_priority not null default 'normal',
  required boolean not null default true,
  evidence text,
  blocked_reason text,
  estimate_hours numeric(6,2),
  source text,
  completed_at timestamptz,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version int not null default 1
);
create index if not exists pulse_tasks_owner_idx on public.pulse_tasks(owner_person_id, state, due_date);
create index if not exists pulse_tasks_project_idx on public.pulse_tasks(project_id);

create table if not exists public.pulse_task_dependencies (
  task_id uuid not null references public.pulse_tasks(id) on delete cascade,
  depends_on_id uuid not null references public.pulse_tasks(id) on delete cascade,
  kind text not null default 'hard' check (kind in ('hard','gate')),
  created_at timestamptz not null default now(),
  primary key (task_id, depends_on_id)
);
create index if not exists pulse_task_deps_rev_idx on public.pulse_task_dependencies(depends_on_id);

create table if not exists public.pulse_task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.pulse_tasks(id) on delete cascade,
  author_person_id uuid not null references public.pulse_people(id),
  body text not null check (length(btrim(body)) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_cadence (
  id uuid primary key default gen_random_uuid(),
  title text not null unique,
  weekday text,
  interval text,
  owner_person_id uuid references public.pulse_people(id),
  description text
);

-- ---------------------------------------------------------------- approvals, audit, notifications
create table if not exists public.pulse_approvals (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('offer_price_version','budget','scenario_budget','partner_agreement','payout','hire','external_action')),
  title text not null,
  entity_type text not null,
  entity_id text not null,
  payload jsonb not null,
  payload_hash text not null,
  old_values jsonb,
  impact text,
  status public.pulse_approval_status not null default 'pending',
  requested_by uuid references public.pulse_people(id),
  requested_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  decided_by uuid references public.pulse_people(id),
  decided_at timestamptz,
  decision_note text
);

create table if not exists public.pulse_activity (
  id bigint generated always as identity primary key,
  actor_person_id uuid references public.pulse_people(id),
  actor_user_id uuid,
  entity_type text not null,
  entity_id text not null,
  action text not null,
  old_values jsonb,
  new_values jsonb,
  sensitive boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists pulse_activity_entity_idx on public.pulse_activity(entity_type, entity_id, created_at desc);

create table if not exists public.pulse_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_person_id uuid not null references public.pulse_people(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  entity_type text,
  entity_id text,
  dedupe_key text not null unique,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists pulse_notifications_recipient_idx on public.pulse_notifications(recipient_person_id, read_at, created_at desc);

-- ---------------------------------------------------------------- finance (founder + MFA only)
create table if not exists public.pulse_scenarios (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('base','downside','upside','custom')),
  status text not null default 'draft' check (status in ('draft','saved','locked')),
  assumptions jsonb not null,
  months jsonb not null,
  notes text,
  based_on uuid references public.pulse_scenarios(id),
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.pulse_scenario_snapshots (
  id uuid primary key default gen_random_uuid(),
  scenario_id uuid not null references public.pulse_scenarios(id) on delete cascade,
  label text not null,
  calc_version text not null,
  inputs jsonb not null,
  outputs jsonb not null,
  created_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now()
);

-- Raw payment observations: one provider event is stored once (fixture J).
create table if not exists public.pulse_payment_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  external_id text not null,
  business_id text references public.pulse_businesses(id),
  amount numeric(14,2) not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  occurred_at timestamptz not null,
  raw jsonb,
  reconciliation_status text not null default 'unreconciled' check (reconciliation_status in ('unreconciled','matched','mismatch','ignored')),
  received_at timestamptz not null default now(),
  unique (provider, external_id)
);

-- ---------------------------------------------------------------- targets & integrations
create table if not exists public.pulse_kpi_targets (
  id uuid primary key default gen_random_uuid(),
  metric_key text not null,
  label text not null,
  unit text not null check (unit in ('count','usd','ratio')),
  period text not null,
  business_id text references public.pulse_businesses(id),
  target numeric(14,2),
  visibility text not null default 'team' check (visibility in ('team','founder')),
  owner_person_id uuid references public.pulse_people(id),
  source text not null default 'Q1 plan (PLAN, not actual)',
  unique (metric_key, period)
);

create table if not exists public.pulse_integrations (
  provider text primary key,
  state text not null default 'not_connected' check (state in ('not_connected','sandbox','connected','stale','error','disabled')),
  mode text not null,
  purpose text,
  phase int not null default 2,
  owner_person_id uuid references public.pulse_people(id),
  prerequisites text[] not null default '{}',
  last_success_at timestamptz
);

-- ================================================================ guards & triggers

-- Updated-at for simple tables
create or replace function pulse_private.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists pulse_people_touch on public.pulse_people;
create trigger pulse_people_touch before update on public.pulse_people for each row execute function pulse_private.touch_updated_at();
drop trigger if exists pulse_offers_touch on public.pulse_offers;
create trigger pulse_offers_touch before update on public.pulse_offers for each row execute function pulse_private.touch_updated_at();
drop trigger if exists pulse_scenarios_touch on public.pulse_scenarios;
create trigger pulse_scenarios_touch before update on public.pulse_scenarios for each row execute function pulse_private.touch_updated_at();

-- Dependency graph must stay acyclic.
create or replace function pulse_private.check_dependency_cycle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.task_id = new.depends_on_id then
    raise exception 'A task cannot depend on itself' using errcode = 'P0001';
  end if;
  if exists (
    with recursive chain(id) as (
      select new.depends_on_id
      union
      select d.depends_on_id from public.pulse_task_dependencies d join chain c on d.task_id = c.id
    ) select 1 from chain where id = new.task_id
  ) then
    raise exception 'That dependency would create a cycle' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_task_deps_cycle on public.pulse_task_dependencies;
create trigger pulse_task_deps_cycle before insert or update on public.pulse_task_dependencies
  for each row execute function pulse_private.check_dependency_cycle();

-- Task workflow rules: evidence for done, reason for blocked, hard deps first.
create or replace function pulse_private.task_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_open text;
begin
  if tg_op = 'UPDATE' then
    if new.key is distinct from old.key then
      raise exception 'Task IDs are stable and cannot be changed' using errcode = 'P0001';
    end if;
    if auth.uid() is not null and new.owner_person_id is distinct from old.owner_person_id
       and not pulse_private.is_founder() then
      raise exception 'Only founders can reassign a task' using errcode = 'P0001';
    end if;
    new.version := old.version + 1;
    new.updated_at := now();
  end if;

  if tg_op = 'INSERT' or new.state is distinct from old.state then
    if new.state in ('in_progress','done') and tg_op = 'UPDATE' then
      select string_agg(coalesce(t.key, left(t.title, 40)), ', ' order by t.key)
        into v_open
        from public.pulse_task_dependencies d
        join public.pulse_tasks t on t.id = d.depends_on_id
       where d.task_id = new.id and d.kind = 'hard' and t.state not in ('done','cancelled');
      if v_open is not null then
        raise exception 'Blocked by unfinished dependencies: %', v_open using errcode = 'P0001';
      end if;
    end if;
    if new.state = 'done' and coalesce(btrim(new.evidence), '') = '' then
      raise exception 'Add evidence before marking this task done' using errcode = 'P0001';
    end if;
    if new.state = 'blocked' and coalesce(btrim(new.blocked_reason), '') = '' then
      raise exception 'Say what is blocking this task' using errcode = 'P0001';
    end if;
    new.completed_at := case when new.state = 'done' then now() else null end;
  end if;
  return new;
end $$;
drop trigger if exists pulse_tasks_guard on public.pulse_tasks;
create trigger pulse_tasks_guard before insert or update on public.pulse_tasks
  for each row execute function pulse_private.task_guard();

-- Offer versions are immutable once submitted; status moves only via approvals.
create or replace function pulse_private.offer_version_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.approval_status in ('pending','approved','rejected','superseded')
     and (new.price_usd is distinct from old.price_usd or new.billing is distinct from old.billing
          or new.effective_date is distinct from old.effective_date or new.currency is distinct from old.currency
          or new.offer_id is distinct from old.offer_id or new.version is distinct from old.version) then
    raise exception 'Submitted price versions cannot be edited; propose a new version instead' using errcode = 'P0001';
  end if;
  if new.approval_status is distinct from old.approval_status
     and coalesce(current_setting('pulse.approval_exec', true), '') <> 'on'
     and not (old.approval_status = 'draft' and new.approval_status = 'pending') then
    raise exception 'Version status changes only through the approval queue' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists pulse_offer_versions_guard on public.pulse_offer_versions;
create trigger pulse_offer_versions_guard before update on public.pulse_offer_versions
  for each row execute function pulse_private.offer_version_guard();

-- Activity log is append-only.
create or replace function pulse_private.block_mutation() returns trigger language plpgsql as $$
begin raise exception 'Audit records are immutable' using errcode = 'P0001'; end $$;
drop trigger if exists pulse_activity_immutable on public.pulse_activity;
create trigger pulse_activity_immutable before update or delete on public.pulse_activity
  for each row execute function pulse_private.block_mutation();
drop trigger if exists pulse_snapshots_immutable on public.pulse_scenario_snapshots;
create trigger pulse_snapshots_immutable before update on public.pulse_scenario_snapshots
  for each row execute function pulse_private.block_mutation();

-- Generic audit writer.
create or replace function pulse_private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end;
  v_changed_old jsonb := '{}'; v_changed_new jsonb := '{}';
  k text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k not in ('updated_at','version') and v_new -> k is distinct from v_old -> k then
        v_changed_old := v_changed_old || jsonb_build_object(k, v_old -> k);
        v_changed_new := v_changed_new || jsonb_build_object(k, v_new -> k);
      end if;
    end loop;
    if v_changed_new = '{}'::jsonb then return new; end if;
  else
    v_changed_new := v_new; v_changed_old := v_old;
  end if;
  insert into public.pulse_activity(actor_person_id, actor_user_id, entity_type, entity_id, action, old_values, new_values, sensitive)
  values (pulse_private.current_person_id(), auth.uid(), tg_argv[0],
          coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'provider'), lower(tg_op),
          nullif(v_changed_old, '{}'::jsonb), v_changed_new, coalesce(tg_argv[1], 'false')::boolean);
  return coalesce(new, old);
end $$;

drop trigger if exists pulse_tasks_audit on public.pulse_tasks;
create trigger pulse_tasks_audit after insert or update on public.pulse_tasks for each row execute function pulse_private.audit('task');
drop trigger if exists pulse_offer_versions_audit on public.pulse_offer_versions;
create trigger pulse_offer_versions_audit after insert or update on public.pulse_offer_versions for each row execute function pulse_private.audit('offer_version');
drop trigger if exists pulse_offers_audit on public.pulse_offers;
create trigger pulse_offers_audit after insert or update on public.pulse_offers for each row execute function pulse_private.audit('offer');
drop trigger if exists pulse_approvals_audit on public.pulse_approvals;
create trigger pulse_approvals_audit after insert or update on public.pulse_approvals for each row execute function pulse_private.audit('approval');
drop trigger if exists pulse_people_audit on public.pulse_people;
create trigger pulse_people_audit after insert or update on public.pulse_people for each row execute function pulse_private.audit('person', 'true');
drop trigger if exists pulse_scenarios_audit on public.pulse_scenarios;
create trigger pulse_scenarios_audit after insert or update on public.pulse_scenarios for each row execute function pulse_private.audit('scenario', 'true');

-- In-app notifications on transitions only, deduplicated.
create or replace function pulse_private.notify(p_recipient uuid, p_kind text, p_title text, p_body text,
  p_link text, p_entity_type text, p_entity_id text, p_dedupe text) returns void
language sql security definer set search_path = '' as $$
  insert into public.pulse_notifications(recipient_person_id, kind, title, body, link, entity_type, entity_id, dedupe_key)
  select p_recipient, p_kind, p_title, p_body, p_link, p_entity_type, p_entity_id, p_dedupe
  where p_recipient is not null
    and p_recipient is distinct from pulse_private.current_person_id()  -- don't notify yourself
  on conflict (dedupe_key) do nothing
$$;

create or replace function pulse_private.task_notifications() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_label text := coalesce(new.key || ' · ', '') || left(new.title, 80);
begin
  if new.owner_person_id is distinct from old.owner_person_id then
    perform pulse_private.notify(new.owner_person_id, 'task_assigned', 'Assigned to you: ' || v_label, null,
      '/tasks/' || new.id, 'task', new.id::text, 'assigned:' || new.id || ':' || new.owner_person_id || ':' || new.version);
  end if;
  if new.state = 'done' and old.state <> 'done' then
    -- Dependents whose hard dependencies are now all finished become unblocked.
    for r in
      select t.id, t.key, t.title, t.owner_person_id from public.pulse_task_dependencies d
      join public.pulse_tasks t on t.id = d.task_id
      where d.depends_on_id = new.id and t.state in ('planned','blocked')
        and not exists (select 1 from public.pulse_task_dependencies d2 join public.pulse_tasks t2 on t2.id = d2.depends_on_id
                        where d2.task_id = t.id and d2.kind = 'hard' and t2.state not in ('done','cancelled'))
    loop
      perform pulse_private.notify(r.owner_person_id, 'task_unblocked',
        'Ready to start: ' || coalesce(r.key || ' · ', '') || left(r.title, 80),
        'Its last dependency (' || coalesce(new.key, 'a task') || ') is done.',
        '/tasks/' || r.id, 'task', r.id::text, 'unblocked:' || r.id || ':' || new.id);
    end loop;
  end if;
  if new.state = 'blocked' and old.state <> 'blocked' then
    for r in select p.id from public.pulse_people p where p.role = 'founder' and p.status = 'active' loop
      perform pulse_private.notify(r.id, 'task_blocked', 'Blocked: ' || v_label, new.blocked_reason,
        '/tasks/' || new.id, 'task', new.id::text, 'blocked:' || new.id || ':' || r.id || ':' || new.version);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists pulse_tasks_notify on public.pulse_tasks;
create trigger pulse_tasks_notify after update on public.pulse_tasks for each row execute function pulse_private.task_notifications();

-- ================================================================ RPC (exposed)

-- Who am I in PULSE? Also claims a pending invite for a verified email.
create or replace function public.pulse_me() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_inv record;
  v_person public.pulse_people;
  v_has_factor boolean;
begin
  if v_uid is null then return jsonb_build_object('signed_in', false); end if;
  select email, email_confirmed_at into v_email, v_confirmed from auth.users where id = v_uid;

  select * into v_person from public.pulse_people where user_id = v_uid;
  if v_person.id is null and v_confirmed is not null then
    select * into v_inv from public.pulse_invites
     where lower(email) = lower(v_email) and status = 'pending' order by created_at desc limit 1;
    if v_inv.id is not null then
      update public.pulse_people set user_id = v_uid, status = 'active', email = v_email, role = v_inv.role
       where id = v_inv.person_id and (user_id is null or user_id = v_uid)
       returning * into v_person;
      update public.pulse_invites set status = 'claimed', claimed_at = now() where id = v_inv.id;
    end if;
  end if;

  select exists (select 1 from auth.mfa_factors f where f.user_id = v_uid and f.status = 'verified') into v_has_factor;

  if v_person.id is null or v_person.status <> 'active' then
    return jsonb_build_object('signed_in', true, 'member', false, 'email', v_email);
  end if;
  return jsonb_build_object(
    'signed_in', true, 'member', true, 'email', v_email,
    'person_id', v_person.id, 'name', v_person.name, 'role', v_person.role, 'title', v_person.title,
    'is_founder', v_person.role = 'founder',
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'has_mfa_factor', v_has_factor,
    'mfa_required', v_person.role = 'founder'
  );
end $$;

-- Propose a new price version → pending approval. Never edits sold/approved versions.
create or replace function public.pulse_propose_offer_version(
  p_offer_id text, p_price_usd numeric, p_billing text, p_effective_date date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_offer public.pulse_offers;
  v_prev public.pulse_offer_versions;
  v_version_id uuid;
  v_next int;
  v_payload jsonb;
  v_approval uuid;
begin
  if v_me is null then raise exception 'Not a PULSE member' using errcode = '42501'; end if;
  if pulse_private.my_role() not in ('founder','marketing','sales') then
    raise exception 'Your role cannot propose price changes' using errcode = '42501';
  end if;
  select * into v_offer from public.pulse_offers where id = p_offer_id and archived_at is null;
  if v_offer.id is null then raise exception 'Unknown offer' using errcode = 'P0002'; end if;
  if p_price_usd is not null and p_price_usd < 0 then raise exception 'Price cannot be negative' using errcode = '22023'; end if;
  if p_effective_date is null then raise exception 'Effective date is required' using errcode = '22023'; end if;

  select * into v_prev from public.pulse_offer_versions where offer_id = p_offer_id
   order by (approval_status = 'approved') desc, version desc limit 1;
  select coalesce(max(version), 0) + 1 into v_next from public.pulse_offer_versions where offer_id = p_offer_id;

  insert into public.pulse_offer_versions(offer_id, version, price_usd, billing, effective_date, approval_status, note, created_by)
  values (p_offer_id, v_next, p_price_usd, coalesce(p_billing, v_offer.billing), p_effective_date, 'pending', p_note, v_me)
  returning id into v_version_id;

  v_payload := jsonb_build_object('offer_id', p_offer_id, 'version_id', v_version_id, 'version', v_next,
    'price_usd', p_price_usd, 'currency', 'USD', 'billing', coalesce(p_billing, v_offer.billing), 'effective_date', p_effective_date);

  insert into public.pulse_approvals(kind, title, entity_type, entity_id, payload, payload_hash, old_values, impact, requested_by)
  values ('offer_price_version', v_offer.name || ' price v' || v_next, 'offer_version', v_version_id::text,
    v_payload, md5(v_payload::text),
    case when v_prev.id is null then null else jsonb_build_object('version', v_prev.version, 'price_usd', v_prev.price_usd,
      'billing', v_prev.billing, 'effective_date', v_prev.effective_date, 'status', v_prev.approval_status) end,
    'New dated price version. Existing contracts, quotes and invoices keep their booked price.', v_me)
  returning id into v_approval;

  perform pulse_private.notify(p.id, 'approval_requested', 'Approval needed: ' || v_offer.name || ' price v' || v_next,
    null, '/approvals', 'approval', v_approval::text, 'approval:' || v_approval || ':' || p.id)
  from public.pulse_people p where p.role = 'founder' and p.status = 'active';
  return v_approval;
end $$;

-- Submit an existing draft version (e.g. seeded catalog) for approval.
create or replace function public.pulse_submit_offer_version(p_version_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_v public.pulse_offer_versions;
  v_offer public.pulse_offers;
  v_payload jsonb;
  v_approval uuid;
begin
  if v_me is null or pulse_private.my_role() not in ('founder','marketing','sales') then
    raise exception 'Your role cannot submit price versions' using errcode = '42501';
  end if;
  select * into v_v from public.pulse_offer_versions where id = p_version_id for update;
  if v_v.id is null then raise exception 'Unknown version' using errcode = 'P0002'; end if;
  if v_v.approval_status <> 'draft' then raise exception 'Only draft versions can be submitted' using errcode = 'P0001'; end if;
  select * into v_offer from public.pulse_offers where id = v_v.offer_id;
  update public.pulse_offer_versions set approval_status = 'pending' where id = p_version_id;
  v_payload := jsonb_build_object('offer_id', v_v.offer_id, 'version_id', v_v.id, 'version', v_v.version,
    'price_usd', v_v.price_usd, 'currency', v_v.currency, 'billing', v_v.billing, 'effective_date', v_v.effective_date);
  insert into public.pulse_approvals(kind, title, entity_type, entity_id, payload, payload_hash, impact, requested_by)
  values ('offer_price_version', v_offer.name || ' price v' || v_v.version, 'offer_version', v_v.id::text,
    v_payload, md5(v_payload::text), 'Confirms the catalog price from its effective date. No sold contract changes.', v_me)
  returning id into v_approval;
  perform pulse_private.notify(p.id, 'approval_requested', 'Approval needed: ' || v_offer.name || ' price v' || v_v.version,
    null, '/approvals', 'approval', v_approval::text, 'approval:' || v_approval || ':' || p.id)
  from public.pulse_people p where p.role = 'founder' and p.status = 'active';
  return v_approval;
end $$;

-- Decide an approval. Founder + MFA; exact payload hash must match what the approver saw.
create or replace function public.pulse_decide_approval(p_approval_id uuid, p_decision text, p_note text, p_payload_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_a public.pulse_approvals;
  v_status public.pulse_approval_status;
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
    end if;
  else
    v_status := 'executed';
    if v_a.kind = 'offer_price_version' then
      update public.pulse_offer_versions
         set approval_status = 'approved', approved_by = v_me, approved_at = now()
       where id = (v_a.payload ->> 'version_id')::uuid and approval_status = 'pending'
         and price_usd is not distinct from (v_a.payload ->> 'price_usd')::numeric
         and effective_date = (v_a.payload ->> 'effective_date')::date;
      if not found then
        update public.pulse_approvals set status = 'failed', decided_by = v_me, decided_at = now(),
          decision_note = 'Version no longer matches the approved payload' where id = v_a.id;
        return jsonb_build_object('status', 'failed');
      end if;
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

-- Founder invites a teammate (links to an existing or future verified login).
create or replace function public.pulse_invite(p_person_id uuid, p_email text, p_role public.pulse_role)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not pulse_private.is_founder_mfa() then
    raise exception 'Founder access with two-factor verification is required to invite' using errcode = '42501';
  end if;
  if p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email' using errcode = '22023'; end if;
  update public.pulse_invites set status = 'revoked' where person_id = p_person_id and status = 'pending';
  insert into public.pulse_invites(email, person_id, role, invited_by)
  values (lower(btrim(p_email)), p_person_id, p_role, pulse_private.current_person_id()) returning id into v_id;
  update public.pulse_people set status = case when user_id is null then 'invited' else status end,
         email = lower(btrim(p_email)) where id = p_person_id;
  return v_id;
end $$;

-- Founder revokes access immediately.
create or replace function public.pulse_revoke_access(p_person_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not pulse_private.is_founder_mfa() then raise exception 'Founder MFA required' using errcode = '42501'; end if;
  if p_person_id = pulse_private.current_person_id() then raise exception 'You cannot revoke your own access' using errcode = 'P0001'; end if;
  update public.pulse_invites set status = 'revoked' where person_id = p_person_id and status = 'pending';
  update public.pulse_people set status = 'revoked' where id = p_person_id;
end $$;
