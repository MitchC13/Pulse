-- Row-level security: default deny. Enforced in the database, not the UI.

do $$
declare t text;
begin
  foreach t in array array[
    'pulse_businesses','pulse_people','pulse_invites','pulse_compensation','pulse_offers','pulse_offer_versions',
    'pulse_offer_routes','pulse_projects','pulse_milestones','pulse_tasks','pulse_task_dependencies',
    'pulse_task_comments','pulse_cadence','pulse_approvals','pulse_activity','pulse_notifications',
    'pulse_scenarios','pulse_scenario_snapshots','pulse_payment_events','pulse_kpi_targets','pulse_integrations']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- shared reference data (members read)
grant select on public.pulse_businesses, public.pulse_offers, public.pulse_offer_versions, public.pulse_offer_routes,
  public.pulse_projects, public.pulse_milestones, public.pulse_cadence, public.pulse_integrations to authenticated;

drop policy if exists member_read on public.pulse_businesses;
create policy member_read on public.pulse_businesses for select to authenticated using (pulse_private.is_member());
drop policy if exists member_read on public.pulse_offers;
create policy member_read on public.pulse_offers for select to authenticated using (pulse_private.is_member());
drop policy if exists member_read on public.pulse_offer_versions;
create policy member_read on public.pulse_offer_versions for select to authenticated using (pulse_private.is_member());
drop policy if exists member_read on public.pulse_offer_routes;
create policy member_read on public.pulse_offer_routes for select to authenticated using (pulse_private.is_member());
drop policy if exists member_read on public.pulse_projects;
create policy member_read on public.pulse_projects for select to authenticated using (pulse_private.is_member());
drop policy if exists member_read on public.pulse_milestones;
create policy member_read on public.pulse_milestones for select to authenticated using (pulse_private.is_member());
drop policy if exists member_read on public.pulse_cadence;
create policy member_read on public.pulse_cadence for select to authenticated using (pulse_private.is_member());
drop policy if exists member_read on public.pulse_integrations;
create policy member_read on public.pulse_integrations for select to authenticated using (pulse_private.is_member());

-- Founders (MFA) maintain offers and projects directly; prices change only via versions/approvals.
grant insert, update on public.pulse_offers, public.pulse_projects, public.pulse_milestones to authenticated;
drop policy if exists founder_write on public.pulse_offers;
create policy founder_write on public.pulse_offers for all to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());
drop policy if exists founder_write on public.pulse_projects;
create policy founder_write on public.pulse_projects for all to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());
drop policy if exists founder_write on public.pulse_milestones;
create policy founder_write on public.pulse_milestones for all to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());

-- ---------------------------------------------------------------- people (no compensation here)
grant select on public.pulse_people to authenticated;
grant update (title, capacity_hours_week, accountability, business_scope, role) on public.pulse_people to authenticated;
drop policy if exists member_read on public.pulse_people;
create policy member_read on public.pulse_people for select to authenticated using (pulse_private.is_member());
drop policy if exists founder_update on public.pulse_people;
create policy founder_update on public.pulse_people for update to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());

grant select on public.pulse_invites to authenticated;
drop policy if exists founder_read on public.pulse_invites;
create policy founder_read on public.pulse_invites for select to authenticated using (pulse_private.is_founder_mfa());

grant select, insert, update on public.pulse_compensation to authenticated;
drop policy if exists founder_all on public.pulse_compensation;
create policy founder_all on public.pulse_compensation for all to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());

-- ---------------------------------------------------------------- tasks
grant select, insert on public.pulse_tasks to authenticated;
grant update (title, description, project_id, milestone_id, business_id, offer_id, owner_person_id, due_date, state,
  priority, required, evidence, blocked_reason, estimate_hours) on public.pulse_tasks to authenticated;
drop policy if exists member_read on public.pulse_tasks;
create policy member_read on public.pulse_tasks for select to authenticated using (pulse_private.is_member());
drop policy if exists member_insert on public.pulse_tasks;
create policy member_insert on public.pulse_tasks for insert to authenticated
  with check (pulse_private.is_member() and created_by = pulse_private.current_person_id()
              and (owner_person_id = pulse_private.current_person_id() or pulse_private.is_founder()));
drop policy if exists owner_or_founder_update on public.pulse_tasks;
create policy owner_or_founder_update on public.pulse_tasks for update to authenticated
  using (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id())
  with check (pulse_private.is_founder() or owner_person_id = pulse_private.current_person_id());

grant select, insert, delete on public.pulse_task_dependencies to authenticated;
drop policy if exists member_read on public.pulse_task_dependencies;
create policy member_read on public.pulse_task_dependencies for select to authenticated using (pulse_private.is_member());
drop policy if exists owner_or_founder_write on public.pulse_task_dependencies;
create policy owner_or_founder_write on public.pulse_task_dependencies for insert to authenticated
  with check (pulse_private.is_founder() or exists (select 1 from public.pulse_tasks t
    where t.id = task_id and t.owner_person_id = pulse_private.current_person_id()));
drop policy if exists owner_or_founder_delete on public.pulse_task_dependencies;
create policy owner_or_founder_delete on public.pulse_task_dependencies for delete to authenticated
  using (pulse_private.is_founder() or exists (select 1 from public.pulse_tasks t
    where t.id = task_id and t.owner_person_id = pulse_private.current_person_id()));

grant select, insert on public.pulse_task_comments to authenticated;
drop policy if exists member_read on public.pulse_task_comments;
create policy member_read on public.pulse_task_comments for select to authenticated using (pulse_private.is_member());
drop policy if exists member_comment on public.pulse_task_comments;
create policy member_comment on public.pulse_task_comments for insert to authenticated
  with check (pulse_private.is_member() and author_person_id = pulse_private.current_person_id());

-- ---------------------------------------------------------------- approvals / activity / notifications
grant select on public.pulse_approvals to authenticated;
drop policy if exists founder_or_requester_read on public.pulse_approvals;
create policy founder_or_requester_read on public.pulse_approvals for select to authenticated
  using (pulse_private.is_founder() or requested_by = pulse_private.current_person_id());

grant select on public.pulse_activity to authenticated;
drop policy if exists scoped_read on public.pulse_activity;
create policy scoped_read on public.pulse_activity for select to authenticated
  using (pulse_private.is_founder_mfa()
         or (pulse_private.is_member() and not sensitive and entity_type in ('task','offer','offer_version')));

grant select on public.pulse_notifications to authenticated;
grant update (read_at) on public.pulse_notifications to authenticated;
drop policy if exists own_read on public.pulse_notifications;
create policy own_read on public.pulse_notifications for select to authenticated
  using (pulse_private.is_member() and recipient_person_id = pulse_private.current_person_id());
drop policy if exists own_mark_read on public.pulse_notifications;
create policy own_mark_read on public.pulse_notifications for update to authenticated
  using (pulse_private.is_member() and recipient_person_id = pulse_private.current_person_id())
  with check (recipient_person_id = pulse_private.current_person_id());

-- ---------------------------------------------------------------- finance: founders + MFA only
grant select, insert, update on public.pulse_scenarios to authenticated;
drop policy if exists founder_mfa on public.pulse_scenarios;
create policy founder_mfa on public.pulse_scenarios for all to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa() and status <> 'locked');

grant select, insert on public.pulse_scenario_snapshots to authenticated;
drop policy if exists founder_mfa on public.pulse_scenario_snapshots;
create policy founder_mfa on public.pulse_scenario_snapshots for all to authenticated
  using (pulse_private.is_founder_mfa()) with check (pulse_private.is_founder_mfa());

grant select on public.pulse_payment_events to authenticated;
drop policy if exists founder_mfa on public.pulse_payment_events;
create policy founder_mfa on public.pulse_payment_events for select to authenticated using (pulse_private.is_founder_mfa());

-- KPI targets: team-visible operational targets; money targets founder-only.
grant select on public.pulse_kpi_targets to authenticated;
drop policy if exists scoped_read on public.pulse_kpi_targets;
create policy scoped_read on public.pulse_kpi_targets for select to authenticated
  using ((visibility = 'team' and pulse_private.is_member()) or pulse_private.is_founder_mfa());

-- ---------------------------------------------------------------- RPC execute rights
revoke execute on function public.pulse_me() from public, anon;
revoke execute on function public.pulse_propose_offer_version(text, numeric, text, date, text) from public, anon;
revoke execute on function public.pulse_submit_offer_version(uuid) from public, anon;
revoke execute on function public.pulse_decide_approval(uuid, text, text, text) from public, anon;
revoke execute on function public.pulse_invite(uuid, text, public.pulse_role) from public, anon;
revoke execute on function public.pulse_revoke_access(uuid) from public, anon;
grant execute on function public.pulse_me() to authenticated;
grant execute on function public.pulse_propose_offer_version(text, numeric, text, date, text) to authenticated;
grant execute on function public.pulse_submit_offer_version(uuid) to authenticated;
grant execute on function public.pulse_decide_approval(uuid, text, text, text) to authenticated;
grant execute on function public.pulse_invite(uuid, text, public.pulse_role) to authenticated;
grant execute on function public.pulse_revoke_access(uuid) to authenticated;
revoke execute on all functions in schema pulse_private from public, anon;
grant execute on all functions in schema pulse_private to authenticated;
