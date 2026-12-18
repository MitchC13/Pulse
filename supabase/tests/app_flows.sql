-- PULSE HQ app-flow tests: the exact reads/writes the server actions perform, per persona.
-- Same harness as access_and_rules.sql: everything rolls back; results come back in the error text.
do $$
declare
  r jsonb := '{}';
  v int; v_txt text; v_json jsonb;
  mitch uuid := ':mitch';
  other uuid := ':other';
  isaac_pid uuid; mitch_pid uuid; t_new uuid; t_q1_010 uuid; v_ver uuid; v_appr uuid; v_hash text; v_sc uuid;
begin
  select id into isaac_pid from public.pulse_people where name = 'Isaac';
  select id into t_q1_010 from public.pulse_tasks where key = 'Q1-010';
  -- Simulate Isaac as an active member using the non-member test login.
  update public.pulse_people set user_id = other, status = 'active' where id = isaac_pid;

  -- ---------- Isaac (marketing, aal1)
  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  -- createTask: own task, created_by = me, readable key
  insert into public.pulse_tasks(title, owner_person_id, created_by, key, source, priority, required)
  values ('Test task from app', isaac_pid, isaac_pid, 'PH-001', 'PULSE', 'normal', true) returning id into t_new;
  r := r || jsonb_build_object('isaac_create_own_task', t_new is not null);
  begin
    insert into public.pulse_tasks(title, owner_person_id, created_by, key) values ('Assign to someone else', (select id from public.pulse_people where name='Sammy'), isaac_pid, 'PH-002');
    r := r || jsonb_build_object('isaac_assign_other', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('isaac_assign_other', 'denied'); end;
  -- addComment on any task
  insert into public.pulse_task_comments(task_id, author_person_id, body) values (t_q1_010, isaac_pid, 'Baseline draft is in the shared folder');
  r := r || jsonb_build_object('isaac_comment', 'ok');
  begin
    insert into public.pulse_task_comments(task_id, author_person_id, body) values (t_q1_010, (select id from public.pulse_people where name='Sammy'), 'spoof');
    r := r || jsonb_build_object('isaac_spoof_comment', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('isaac_spoof_comment', 'denied'); end;
  -- addDependency on own task, then a cycle attempt
  insert into public.pulse_task_dependencies(task_id, depends_on_id, kind) values (t_new, t_q1_010, 'hard');
  r := r || jsonb_build_object('isaac_add_dep_own', 'ok');
  begin
    insert into public.pulse_task_dependencies(task_id, depends_on_id, kind) values (t_q1_010, t_new, 'hard');
    r := r || jsonb_build_object('cycle', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('cycle', sqlerrm); end;
  -- start own task while its dependency is open
  begin
    update public.pulse_tasks set state = 'in_progress' where id = t_new;
    r := r || jsonb_build_object('start_with_open_dep', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('start_with_open_dep', sqlerrm); end;
  -- updateTaskDetails on own task
  update public.pulse_tasks set title = 'Renamed', due_date = '2027-01-20', priority = 'high', estimate_hours = 3 where id = t_new;
  get diagnostics v = row_count; r := r || jsonb_build_object('isaac_edit_own_rows', v);
  -- milestone date: founders only
  update public.pulse_milestones set due_date = '2027-01-10' where key = 'M1';
  get diagnostics v = row_count; r := r || jsonb_build_object('isaac_move_milestone_rows', v);
  -- propose price (marketing allowed)
  v_appr := public.pulse_propose_offer_version('AG-SEO', 1697, 'monthly', '2027-02-01', 'Test proposal');
  r := r || jsonb_build_object('isaac_propose', v_appr is not null);
  select count(*) into v from public.pulse_approvals; r := r || jsonb_build_object('isaac_sees_approvals', v);
  -- page reads
  select count(*) into v from public.pulse_activity where entity_type = 'task' and entity_id = t_new::text; r := r || jsonb_build_object('isaac_task_history', v);
  select count(*) into v from public.pulse_scenario_snapshots; r := r || jsonb_build_object('isaac_snapshots', v);
  select count(*) into v from public.pulse_invites; r := r || jsonb_build_object('isaac_invites', v);
  select count(*) into v from public.pulse_compensation c join public.pulse_people p on p.id = c.person_id; r := r || jsonb_build_object('isaac_comp_embed', v);
  reset role;

  -- ---------- Mitch (founder, aal2)
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  v_json := public.pulse_me(); mitch_pid := (v_json ->> 'person_id')::uuid;
  r := r || jsonb_build_object('mitch_role', v_json ->> 'role', 'mitch_founder', v_json -> 'is_founder');
  select count(*) into v from public.pulse_notifications where read_at is null; r := r || jsonb_build_object('mitch_unread', v);
  update public.pulse_notifications set read_at = now() where read_at is null;
  get diagnostics v = row_count; r := r || jsonb_build_object('mitch_mark_read_rows', v);
  -- submit the seeded SEO draft, then approve it with the hash the page shows
  select id into v_ver from public.pulse_offer_versions where offer_id = 'TLD-ACQ' and approval_status = 'draft' limit 1;
  v_appr := public.pulse_submit_offer_version(v_ver);
  select payload_hash into v_hash from public.pulse_approvals where id = v_appr;
  r := r || jsonb_build_object('mitch_approve', public.pulse_decide_approval(v_appr, 'approve', null, v_hash));
  select approval_status into v_txt from public.pulse_offer_versions where id = v_ver; r := r || jsonb_build_object('acq_v1_status', v_txt);
  -- reject Isaac's proposal (note required by the app; the DB accepts any)
  select id, payload_hash into v_appr, v_hash from public.pulse_approvals where status = 'pending' and title like '%v2%' limit 1;
  r := r || jsonb_build_object('mitch_reject', public.pulse_decide_approval(v_appr, 'reject', 'Not this quarter', v_hash));
  -- reassign Isaac's task to Mitch (founder may)
  update public.pulse_tasks set owner_person_id = mitch_pid where id = t_new;
  get diagnostics v = row_count; r := r || jsonb_build_object('mitch_reassign_rows', v);
  -- move milestone
  update public.pulse_milestones set due_date = '2027-01-05' where key = 'M1';
  get diagnostics v = row_count; r := r || jsonb_build_object('mitch_move_milestone_rows', v);
  -- save a scenario copy and snapshot it
  insert into public.pulse_scenarios(name, kind, status, assumptions, months, based_on, created_by)
  select 'Downside test', 'downside', 'saved', assumptions, months, id, mitch_pid from public.pulse_scenarios where kind = 'base' returning id into v_sc;
  insert into public.pulse_scenario_snapshots(scenario_id, label, calc_version, inputs, outputs, created_by)
  values (v_sc, 'Test snap', 'pulse-fin-1.0.0', '{}'::jsonb, '{}'::jsonb, mitch_pid);
  r := r || jsonb_build_object('mitch_scenario_saved', v_sc is not null);
  begin
    update public.pulse_scenario_snapshots set label = 'edited' where scenario_id = v_sc;
    r := r || jsonb_build_object('snapshot_edit', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('snapshot_edit', sqlerrm); end;
  select count(*) into v from public.pulse_compensation c join public.pulse_people p on p.id = c.person_id; r := r || jsonb_build_object('mitch_comp_embed', v);
  reset role;

  -- ---------- Isaac again: sees the outcome notification, not finance
  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  select count(*) into v from public.pulse_notifications where kind in ('approval_decided','task_assigned'); r := r || jsonb_build_object('isaac_notified', v);
  select count(*) into v from public.pulse_scenarios; r := r || jsonb_build_object('isaac_scenarios', v);
  reset role;

  raise exception 'PULSE_TEST_RESULTS %', r::text;
end $$;
