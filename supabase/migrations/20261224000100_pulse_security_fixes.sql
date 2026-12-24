-- PULSE security fixes from the 24 Dec 2026 review. Policies, functions and triggers only: no table, column or data changes.
-- Safe to run more than once. Not applied by this commit: a founder applies it in Supabase after review.
--
-- 1. Founder powers need a two-factor (MFA) session everywhere, not only for finance.
-- 2. A member can't link a task to a customer they can't edit (that link used to unlock the customer's records),
--    can't set onboarding step types, and can't take the task numbers the system uses (ON-, EV-, TK-).
-- 3. A payment can only point at a purchase or deal of the same customer.
-- 4. Archiving content no longer keeps its approval; edits to published content go back to review.
-- 5. Only a founder removes a dependency from an onboarding step (the "payment first" rule).
-- 6. Only a founder reassigns an event or partner owner; only a founder or the event owner changes the host.

-- ================================================================ 1. Founder powers require MFA
-- is_founder() now means "founder signed in with MFA". A founder signed in with a password only is treated as a
-- viewer by my_role(), so role checks that list 'founder' don't apply either. pulse_me() reads the role directly,
-- so the app still knows to send them to the two-factor step.
create or replace function pulse_private.is_founder() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pulse_people p
                 where p.user_id = auth.uid() and p.status = 'active' and p.role = 'founder')
     and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
$$;

create or replace function pulse_private.is_founder_mfa() returns boolean
language sql stable security definer set search_path = '' as $$
  select pulse_private.is_founder()
$$;

create or replace function pulse_private.my_role() returns public.pulse_role
language sql stable security definer set search_path = '' as $$
  select case when p.role = 'founder' and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2'
              then 'viewer'::public.pulse_role else p.role end
    from public.pulse_people p where p.user_id = auth.uid() and p.status = 'active'
$$;

-- ================================================================ 2. Tasks: no self-granted customer access
-- Column-level update grants already keep these links fixed after insert; this closes the insert path.
drop policy if exists member_insert on public.pulse_tasks;
create policy member_insert on public.pulse_tasks for insert to authenticated
  with check (pulse_private.is_member() and created_by = pulse_private.current_person_id()
              and (owner_person_id = pulse_private.current_person_id() or pulse_private.is_founder())
              and (not restricted or pulse_private.is_founder_mfa())
              and (account_id is null or pulse_private.can_edit_account(account_id))
              and (engagement_id is null or exists (select 1 from public.pulse_engagements e
                    where e.id = engagement_id and pulse_private.can_edit_account(e.account_id)))
              and (step_kind is null or pulse_private.is_founder())
              and (key is null or key ~ '^PH-[0-9]{1,6}$' or pulse_private.is_founder()));

-- ================================================================ 3. Payments stay with their own customer
create or replace function pulse_private.collection_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if new.engagement_id is not null and not exists (
       select 1 from public.pulse_engagements e where e.id = new.engagement_id and e.account_id = new.account_id) then
    raise exception 'That purchase belongs to a different customer' using errcode = 'P0001';
  end if;
  if new.opportunity_id is not null and not exists (
       select 1 from public.pulse_opportunities o where o.id = new.opportunity_id and o.account_id = new.account_id) then
    raise exception 'That deal belongs to a different customer' using errcode = 'P0001';
  end if;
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

-- ================================================================ 4. Content approval can't be carried past an edit
create or replace function pulse_private.content_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_can_approve boolean := pulse_private.is_founder() or pulse_private.is_role('marketing');
begin
  -- Changing approved words, assets or channel needs a fresh approval. An approver who edits re-approves;
  -- anyone else's edit sends it back to review. Published and archived items count as approved content too.
  if tg_op = 'UPDATE' and old.status in ('approved','scheduled','published','archived')
     and (new.title, coalesce(new.caption, ''), coalesce(new.cta, ''), coalesce(new.asset_url, ''), new.channel)
         is distinct from (old.title, coalesce(old.caption, ''), coalesce(old.cta, ''), coalesce(old.asset_url, ''), old.channel) then
    if v_can_approve and new.status in ('approved','scheduled','published') then
      new.approved_by := pulse_private.current_person_id(); new.approved_at := now();
    elsif new.status = 'archived' then
      new.approved_by := null; new.approved_at := null;
    else
      new.status := 'in_review';
    end if;
  end if;
  if new.status in ('idea','drafting','in_review') then
    new.approved_by := null; new.approved_at := null;
  end if;
  -- Coming back out of the archive needs a fresh approval, whoever does it.
  if tg_op = 'UPDATE' and old.status = 'archived' and new.status in ('scheduled','published') and not v_can_approve then
    raise exception 'Only a founder or marketing can bring archived content back out' using errcode = '42501';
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

-- ================================================================ 5. Onboarding order: only founders remove a step's dependency
drop policy if exists owner_or_founder_delete on public.pulse_task_dependencies;
create policy owner_or_founder_delete on public.pulse_task_dependencies for delete to authenticated
  using ((pulse_private.is_founder() or exists (select 1 from public.pulse_tasks t
            where t.id = task_id and t.owner_person_id = pulse_private.current_person_id() and t.step_kind is null))
         and exists (select 1 from public.pulse_tasks t where t.id = task_id)
         and exists (select 1 from public.pulse_tasks t where t.id = depends_on_id));

-- ================================================================ 6. Owners and hosts change only through the right person
create or replace function pulse_private.event_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and auth.uid() is not null and not pulse_private.is_founder() then
    if new.owner_person_id is distinct from old.owner_person_id then
      raise exception 'Only a founder can hand an event to someone else' using errcode = '42501';
    end if;
    if new.host_person_id is distinct from old.host_person_id
       and pulse_private.current_person_id() is distinct from old.owner_person_id then
      raise exception 'Only a founder or the event owner can change the host' using errcode = '42501';
    end if;
  end if;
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

create or replace function pulse_private.partner_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  if ((tg_op = 'INSERT' and new.restricted) or (tg_op = 'UPDATE' and new.restricted is distinct from old.restricted))
     and auth.uid() is not null and not pulse_private.is_founder_mfa() then
    raise exception 'Only a founder can change who sees this partner' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.owner_person_id is distinct from old.owner_person_id
     and auth.uid() is not null and not pulse_private.is_founder() then
    raise exception 'Only a founder can hand a partner to someone else' using errcode = '42501';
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
