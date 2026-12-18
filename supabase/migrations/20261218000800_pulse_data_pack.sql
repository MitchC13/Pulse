-- PULSE operating data pack: founder-only records, homes for the pack's plan records, and import bookkeeping.
-- Holds structure only. The pack's contents are loaded by pulse_private.import_pack (next migration), never committed here.

-- ================================================================ 1. Founder-only (restricted) tasks and partners
alter table public.pulse_tasks add column if not exists restricted boolean not null default false;
alter table public.pulse_partners add column if not exists restricted boolean not null default false;
create index if not exists pulse_tasks_restricted_idx on public.pulse_tasks(id) where restricted;

-- Tasks: a restricted task is invisible to everyone but founders signed in with MFA, through every API path.
drop policy if exists member_read on public.pulse_tasks;
create policy member_read on public.pulse_tasks for select to authenticated
  using (pulse_private.is_member() and (not restricted or pulse_private.is_founder_mfa()));
drop policy if exists member_insert on public.pulse_tasks;
create policy member_insert on public.pulse_tasks for insert to authenticated
  with check (pulse_private.is_member() and created_by = pulse_private.current_person_id()
              and (owner_person_id = pulse_private.current_person_id() or pulse_private.is_founder())
              and (not restricted or pulse_private.is_founder_mfa()));
drop policy if exists owner_or_founder_update on public.pulse_tasks;
create policy owner_or_founder_update on public.pulse_tasks for update to authenticated
  using ((pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
         and (not restricted or pulse_private.is_founder_mfa()))
  with check ((pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
              and (not restricted or pulse_private.is_founder_mfa()));

-- Links, comments and the activity log follow the task: the subqueries run under the reader's own policies,
-- so a row tied to a task the reader can't see is hidden too.
drop policy if exists member_read on public.pulse_task_dependencies;
create policy member_read on public.pulse_task_dependencies for select to authenticated
  using (pulse_private.is_member()
         and exists (select 1 from public.pulse_tasks t where t.id = task_id)
         and exists (select 1 from public.pulse_tasks t where t.id = depends_on_id));
drop policy if exists owner_or_founder_write on public.pulse_task_dependencies;
create policy owner_or_founder_write on public.pulse_task_dependencies for insert to authenticated
  with check ((pulse_private.is_founder() or exists (select 1 from public.pulse_tasks t
                 where t.id = task_id and t.owner_person_id = pulse_private.current_person_id()))
              and exists (select 1 from public.pulse_tasks t where t.id = task_id)
              and exists (select 1 from public.pulse_tasks t where t.id = depends_on_id));
drop policy if exists owner_or_founder_delete on public.pulse_task_dependencies;
create policy owner_or_founder_delete on public.pulse_task_dependencies for delete to authenticated
  using ((pulse_private.is_founder() or exists (select 1 from public.pulse_tasks t
            where t.id = task_id and t.owner_person_id = pulse_private.current_person_id()))
         and exists (select 1 from public.pulse_tasks t where t.id = task_id)
         and exists (select 1 from public.pulse_tasks t where t.id = depends_on_id));

drop policy if exists member_read on public.pulse_task_comments;
create policy member_read on public.pulse_task_comments for select to authenticated
  using (pulse_private.is_member() and exists (select 1 from public.pulse_tasks t where t.id = task_id));
drop policy if exists member_comment on public.pulse_task_comments;
create policy member_comment on public.pulse_task_comments for insert to authenticated
  with check (pulse_private.is_member() and author_person_id = pulse_private.current_person_id()
              and exists (select 1 from public.pulse_tasks t where t.id = task_id));

drop policy if exists scoped_read on public.pulse_activity;
create policy scoped_read on public.pulse_activity for select to authenticated
  using (pulse_private.is_founder_mfa()
         or (pulse_private.is_member() and not sensitive and entity_type in ('task','offer','offer_version')
             and (entity_type <> 'task' or exists (select 1 from public.pulse_tasks t where t.id::text = entity_id))));

-- Partners: founder-only prospects stay off the shared list.
drop policy if exists member_read on public.pulse_partners;
create policy member_read on public.pulse_partners for select to authenticated
  using (pulse_private.is_member() and (not restricted or pulse_private.is_founder_mfa()));
drop policy if exists team_insert on public.pulse_partners;
create policy team_insert on public.pulse_partners for insert to authenticated
  with check ((pulse_private.is_founder() or pulse_private.is_role('sales') or pulse_private.is_role('technology'))
              and created_by = pulse_private.current_person_id()
              and (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
              and (not restricted or pulse_private.is_founder_mfa()));
drop policy if exists owner_update on public.pulse_partners;
create policy owner_update on public.pulse_partners for update to authenticated
  using ((pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
         and (not restricted or pulse_private.is_founder_mfa()))
  with check ((pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
              and (not restricted or pulse_private.is_founder_mfa()));

-- Audit rows for restricted tasks are written as sensitive (founders only).
create or replace function pulse_private.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end;
  v_changed_old jsonb := '{}'; v_changed_new jsonb := '{}';
  k text;
  v_sensitive boolean := coalesce(tg_argv[1], 'false')::boolean
    or coalesce((v_new ->> 'restricted')::boolean, false) or coalesce((v_old ->> 'restricted')::boolean, false);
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
          nullif(v_changed_old, '{}'::jsonb), v_changed_new, v_sensitive);
  return coalesce(new, old);
end $$;

-- Task guard: only a founder with MFA (or the importer) marks a task founder-only; blocked messages
-- never name a founder-only task.
create or replace function pulse_private.task_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_open text;
begin
  if (tg_op = 'INSERT' and new.restricted) or (tg_op = 'UPDATE' and new.restricted is distinct from old.restricted) then
    if auth.uid() is not null and not pulse_private.is_founder_mfa() then
      raise exception 'Only a founder can change who sees this task' using errcode = '42501';
    end if;
  end if;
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
      select string_agg(x.label, ', ' order by x.label) into v_open from (
        select distinct case when t.restricted and not pulse_private.is_founder_mfa() then 'a founder-only step'
                             else coalesce(t.key, left(t.title, 40)) end as label
          from public.pulse_task_dependencies d
          join public.pulse_tasks t on t.id = d.depends_on_id
         where d.task_id = new.id and d.kind = 'hard' and t.state not in ('done','cancelled')) x;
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

-- Notifications never carry a founder-only task's title or ID to anyone but a founder.
create or replace function pulse_private.task_notifications() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_label text := coalesce(new.key || ' · ', '') || left(new.title, 80);
  v_is_founder boolean;
begin
  if new.owner_person_id is distinct from old.owner_person_id then
    select p.role = 'founder' into v_is_founder from public.pulse_people p where p.id = new.owner_person_id;
    perform pulse_private.notify(new.owner_person_id, 'task_assigned',
      case when new.restricted and not coalesce(v_is_founder, false) then 'A founder-only task lists you as owner'
           else 'Assigned to you: ' || v_label end,
      case when new.restricted and not coalesce(v_is_founder, false) then 'Ask Mitch or Olivia for the details.' end,
      case when new.restricted and not coalesce(v_is_founder, false) then '/tasks' else '/tasks/' || new.id end,
      'task', new.id::text, 'assigned:' || new.id || ':' || new.owner_person_id || ':' || new.version);
  end if;
  if new.state = 'done' and old.state <> 'done' then
    for r in
      select t.id, t.key, t.title, t.owner_person_id, t.restricted, p.role = 'founder' as owner_is_founder
        from public.pulse_task_dependencies d
        join public.pulse_tasks t on t.id = d.task_id
        left join public.pulse_people p on p.id = t.owner_person_id
       where d.depends_on_id = new.id and t.state in ('planned','blocked')
         and not exists (select 1 from public.pulse_task_dependencies d2 join public.pulse_tasks t2 on t2.id = d2.depends_on_id
                         where d2.task_id = t.id and d2.kind = 'hard' and t2.state not in ('done','cancelled'))
    loop
      if r.restricted and not coalesce(r.owner_is_founder, false) then continue; end if;
      perform pulse_private.notify(r.owner_person_id, 'task_unblocked',
        'Ready to start: ' || coalesce(r.key || ' · ', '') || left(r.title, 80),
        case when new.restricted and not coalesce(r.owner_is_founder, false)
             then 'A founder-only step it was waiting on is done.'
             else 'Its last dependency (' || coalesce(new.key, 'a task') || ') is done.' end,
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

-- Only a founder with MFA marks a partner founder-only.
create or replace function pulse_private.partner_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if ((tg_op = 'INSERT' and new.restricted) or (tg_op = 'UPDATE' and new.restricted is distinct from old.restricted))
     and auth.uid() is not null and not pulse_private.is_founder_mfa() then
    raise exception 'Only a founder can change who sees this partner' using errcode = '42501';
  end if;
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

-- Deal counts behind Partners/Workshops/Events skip founder-only partners for everyone else.
create or replace function public.pulse_attribution_counts()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not pulse_private.is_member() then '{}'::jsonb else jsonb_build_object(
    'campaign', coalesce((select jsonb_object_agg(k, v) from (select campaign_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where stage = 'won'), 'open', count(*) filter (where stage not in ('won','lost'))) v from public.pulse_opportunities where campaign_id is not null group by campaign_id) x), '{}'),
    'workshop', coalesce((select jsonb_object_agg(k, v) from (select workshop_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where stage = 'won'), 'open', count(*) filter (where stage not in ('won','lost'))) v from public.pulse_opportunities where workshop_id is not null group by workshop_id) x), '{}'),
    'partner', coalesce((select jsonb_object_agg(k, v) from (select o.partner_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where o.stage = 'won'), 'open', count(*) filter (where o.stage not in ('won','lost'))) v
        from public.pulse_opportunities o join public.pulse_partners p on p.id = o.partner_id
       where not p.restricted or pulse_private.is_founder_mfa() group by o.partner_id) x), '{}'),
    'event', coalesce((select jsonb_object_agg(k, v) from (select event_id::text k, jsonb_build_object('deals', count(*), 'won', count(*) filter (where stage = 'won'), 'open', count(*) filter (where stage not in ('won','lost'))) v from public.pulse_opportunities where event_id is not null group by event_id) x), '{}')
  ) end
$$;

-- Generic "waiting on a founder-only step" indicator: for each task the caller can see, how many of its
-- hard prerequisites are founder-only and still open. No titles, keys, owners or dates.
create or replace function public.pulse_restricted_blockers()
returns table(task_id uuid, open_count int, total_count int)
language sql stable security definer set search_path = '' as $$
  select d.task_id,
         (count(*) filter (where b.state not in ('done','cancelled')))::int,
         count(*)::int
    from public.pulse_task_dependencies d
    join public.pulse_tasks b on b.id = d.depends_on_id
    join public.pulse_tasks t on t.id = d.task_id
   where pulse_private.is_member() and b.restricted and not t.restricted and d.kind = 'hard'
   group by d.task_id
$$;
revoke execute on function public.pulse_restricted_blockers() from public, anon;
grant execute on function public.pulse_restricted_blockers() to authenticated;

-- ================================================================ 2. Containers and new columns on existing records
alter table public.pulse_businesses add column if not exists kind text not null default 'business';
alter table public.pulse_businesses drop constraint if exists pulse_businesses_kind_check;
alter table public.pulse_businesses add constraint pulse_businesses_kind_check check (kind in ('business','reporting_container'));
update public.pulse_businesses set kind = 'reporting_container' where id = 'SHARED' and kind <> 'reporting_container';

alter table public.pulse_projects add column if not exists start_date date;
alter table public.pulse_projects add column if not exists target_date date;

alter table public.pulse_milestones add column if not exists owner_person_id uuid references public.pulse_people(id);
alter table public.pulse_milestones add column if not exists gate_task_id uuid references public.pulse_tasks(id) on delete set null;
alter table public.pulse_milestones add column if not exists success_evidence text;
alter table public.pulse_milestones add column if not exists status text not null default 'planned';
alter table public.pulse_milestones drop constraint if exists pulse_milestones_status_check;
alter table public.pulse_milestones add constraint pulse_milestones_status_check check (status in ('planned','met','missed','dropped'));

alter table public.pulse_offers add column if not exists positioning text;

alter table public.pulse_offer_routes add column if not exists signal text;
alter table public.pulse_offer_routes add column if not exists owner_person_id uuid references public.pulse_people(id);
alter table public.pulse_offer_routes add column if not exists approval_check text;
alter table public.pulse_offer_routes add column if not exists human_review boolean not null default true;
alter table public.pulse_offer_routes add column if not exists automation_enabled boolean not null default false;
alter table public.pulse_offer_routes drop constraint if exists pulse_offer_routes_automation_off;
alter table public.pulse_offer_routes add constraint pulse_offer_routes_automation_off check (not automation_enabled);

alter table public.pulse_cadence add column if not exists business_id text references public.pulse_businesses(id);
alter table public.pulse_cadence add column if not exists schedule_hint text;
alter table public.pulse_cadence add column if not exists status text not null default 'proposed';
alter table public.pulse_cadence add column if not exists calendar_sync_enabled boolean not null default false;
alter table public.pulse_cadence drop constraint if exists pulse_cadence_calendar_off;
alter table public.pulse_cadence add constraint pulse_cadence_calendar_off check (not calendar_sync_enabled);

alter table public.pulse_kpi_targets add column if not exists cadence text;
alter table public.pulse_kpi_targets add column if not exists definition text;

-- ================================================================ 3. New plan records
create table if not exists public.pulse_pipeline_defs (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  business_id text not null references public.pulse_businesses(id),
  owner_person_id uuid references public.pulse_people(id),
  primary_offer_id text references public.pulse_offers(id),
  record_type text not null check (record_type in ('deal','delivery','partner')),
  deal_pipeline text check (deal_pipeline in ('acquisition','recruiting','agency','partner','other')),
  stages jsonb not null check (jsonb_typeof(stages) = 'array'),
  visibility text not null default 'team' check (visibility in ('team','founder')),
  automation_enabled boolean not null default false check (not automation_enabled),
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_channels (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  business_id text not null references public.pulse_businesses(id),
  name text not null,
  channel text not null,
  offer_id text references public.pulse_offers(id),
  cadence text,
  owner_person_id uuid references public.pulse_people(id),
  owner_reference text,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_goals (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  business_id text references public.pulse_businesses(id),
  owner_person_id uuid references public.pulse_people(id),
  horizon text,
  status text not null,
  success_measure text,
  kind text not null default 'goal' check (kind in ('goal','aspiration')),
  target_mrr_usd numeric,
  visibility text not null default 'team' check (visibility in ('team','founder')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_goal_projects (
  goal_id uuid not null references public.pulse_goals(id) on delete cascade,
  project_id uuid not null references public.pulse_projects(id) on delete cascade,
  primary key (goal_id, project_id)
);

create table if not exists public.pulse_project_tasks (
  project_id uuid not null references public.pulse_projects(id) on delete cascade,
  task_id uuid not null references public.pulse_tasks(id) on delete cascade,
  primary key (project_id, task_id)
);
create index if not exists pulse_project_tasks_task_idx on public.pulse_project_tasks(task_id);

create table if not exists public.pulse_planned_roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  display_name text not null,
  title text,
  business_id text references public.pulse_businesses(id),
  accountability text,
  status text not null default 'proposed_role',
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_hiring_plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  role text not null,
  business_id text references public.pulse_businesses(id),
  owner_person_id uuid references public.pulse_people(id),
  status text not null,
  criteria text[] not null default '{}',
  decision_task_id uuid references public.pulse_tasks(id) on delete set null,
  onboarding_task_id uuid references public.pulse_tasks(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_evidence_notes (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  claim text not null,
  status text not null default 'unverified',
  source_note text,
  verification_needed text,
  public_use_allowed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.pulse_alert_rules (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  trigger_kind text not null,
  recipient_person_id uuid references public.pulse_people(id),
  recipient_reference text,
  action text,
  timing text,
  channel text not null default 'in_app',
  -- Switched off until the founders approve turning automation on; a later change lifts this.
  enabled boolean not null default false check (not enabled),
  external_actions_allowed boolean not null default false check (not external_actions_allowed),
  created_at timestamptz not null default now()
);

-- Founder-only commercial models for partners (proposed terms, not agreements).
create table if not exists public.pulse_commercial_models (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  status text not null,
  terms jsonb not null default '{}',
  activation_allowed boolean not null default false,
  created_at timestamptz not null default now()
);

-- Import bookkeeping (founders only): which pack ID became which record, and every preview/apply report.
create table if not exists public.pulse_import_keys (
  source text not null,
  external_id text not null,
  entity text not null,
  entity_id text not null,
  restricted boolean not null default false,
  imported_at timestamptz not null default now(),
  primary key (source, external_id)
);
create table if not exists public.pulse_import_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  mode text not null check (mode in ('preview','apply')),
  report jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- RLS on the new tables
do $$ declare t text; begin
  foreach t in array array['pulse_pipeline_defs','pulse_channels','pulse_goals','pulse_goal_projects','pulse_project_tasks',
    'pulse_planned_roles','pulse_hiring_plans','pulse_evidence_notes','pulse_alert_rules','pulse_commercial_models',
    'pulse_import_keys','pulse_import_runs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, public', t);
  end loop;
end $$;

-- Team-readable plan records; founders edit.
do $$ declare t text; begin
  foreach t in array array['pulse_channels','pulse_planned_roles','pulse_hiring_plans','pulse_evidence_notes','pulse_alert_rules'] loop
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('drop policy if exists member_read on public.%I', t);
    execute format('create policy member_read on public.%I for select to authenticated using (pulse_private.is_member())', t);
    execute format('drop policy if exists founder_write on public.%I', t);
    execute format('create policy founder_write on public.%I for insert to authenticated with check (pulse_private.is_founder_mfa())', t);
    execute format('drop policy if exists founder_update on public.%I', t);
    execute format('create policy founder_update on public.%I for update to authenticated using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa())', t);
  end loop;
end $$;

-- Pipelines and goals carry their own visibility.
do $$ declare t text; begin
  foreach t in array array['pulse_pipeline_defs','pulse_goals'] loop
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('drop policy if exists scoped_read on public.%I', t);
    execute format('create policy scoped_read on public.%I for select to authenticated using ((visibility = ''team'' and pulse_private.is_member()) or pulse_private.is_founder_mfa())', t);
    execute format('drop policy if exists founder_write on public.%I', t);
    execute format('create policy founder_write on public.%I for insert to authenticated with check (pulse_private.is_founder_mfa())', t);
    execute format('drop policy if exists founder_update on public.%I', t);
    execute format('create policy founder_update on public.%I for update to authenticated using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa())', t);
  end loop;
end $$;

-- Join tables are visible when both ends are visible to the reader.
grant select, insert, delete on public.pulse_goal_projects to authenticated;
drop policy if exists scoped_read on public.pulse_goal_projects;
create policy scoped_read on public.pulse_goal_projects for select to authenticated
  using (pulse_private.is_member() and exists (select 1 from public.pulse_goals g where g.id = goal_id));
drop policy if exists founder_write on public.pulse_goal_projects;
create policy founder_write on public.pulse_goal_projects for insert to authenticated with check (pulse_private.is_founder_mfa());
drop policy if exists founder_delete on public.pulse_goal_projects;
create policy founder_delete on public.pulse_goal_projects for delete to authenticated using (pulse_private.is_founder_mfa());

grant select, insert, delete on public.pulse_project_tasks to authenticated;
drop policy if exists scoped_read on public.pulse_project_tasks;
create policy scoped_read on public.pulse_project_tasks for select to authenticated
  using (pulse_private.is_member() and exists (select 1 from public.pulse_tasks t where t.id = task_id));
drop policy if exists founder_write on public.pulse_project_tasks;
create policy founder_write on public.pulse_project_tasks for insert to authenticated with check (pulse_private.is_founder());
drop policy if exists founder_delete on public.pulse_project_tasks;
create policy founder_delete on public.pulse_project_tasks for delete to authenticated using (pulse_private.is_founder());

-- Founders only.
grant select, insert, update on public.pulse_commercial_models to authenticated;
drop policy if exists founder_mfa on public.pulse_commercial_models;
create policy founder_mfa on public.pulse_commercial_models for all to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());
grant select on public.pulse_import_keys, public.pulse_import_runs to authenticated;
drop policy if exists founder_mfa on public.pulse_import_keys;
create policy founder_mfa on public.pulse_import_keys for select to authenticated using (pulse_private.is_founder_mfa());
drop policy if exists founder_mfa on public.pulse_import_runs;
create policy founder_mfa on public.pulse_import_runs for select to authenticated using (pulse_private.is_founder_mfa());

-- Founder-only audit trail for the new plan records.
drop trigger if exists pulse_goals_audit on public.pulse_goals;
create trigger pulse_goals_audit after insert or update on public.pulse_goals for each row execute function pulse_private.audit('goal', 'true');
drop trigger if exists pulse_commercial_models_audit on public.pulse_commercial_models;
create trigger pulse_commercial_models_audit after insert or update on public.pulse_commercial_models for each row execute function pulse_private.audit('commercial_model', 'true');
drop trigger if exists pulse_hiring_plans_audit on public.pulse_hiring_plans;
create trigger pulse_hiring_plans_audit after insert or update on public.pulse_hiring_plans for each row execute function pulse_private.audit('hiring_plan', 'true');

-- Reports: the Team Work and Partners reports leave out founder-only tasks and partners for everyone else.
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
          from public.pulse_partners p where not p.restricted or pulse_private.is_founder_mfa()) x), '[]'));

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
                                        and (not t.restricted or pulse_private.is_founder_mfa())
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
