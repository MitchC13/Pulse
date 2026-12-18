-- PULSE HQ database acceptance tests (RLS, workflow rules, fixture I and J).
-- Runs entirely inside one DO block that ends by raising an exception carrying
-- the results, so every change is rolled back. Usage: run in the SQL editor
-- (or via the Supabase MCP) as the postgres role; read the JSON in the error.
-- :mitch and :other are replaced by scripts/run-db-tests (auth user ids).
do $$
declare
  r jsonb := '{}';
  v int; v_txt text; v_json jsonb;
  mitch uuid := ':mitch';
  other uuid := ':other';
  t_q1_004 uuid; t_q1_005 uuid; t_q1_001 uuid; t_q1_002 uuid;
  v_approval uuid; v_hash text;

begin
  select id into t_q1_001 from public.pulse_tasks where key = 'Q1-001';
  select id into t_q1_002 from public.pulse_tasks where key = 'Q1-002';
  select id into t_q1_004 from public.pulse_tasks where key = 'Q1-004';
  select id into t_q1_005 from public.pulse_tasks where key = 'Q1-005';

  -- ============ 1. A signed-in KeyOps user with no PULSE membership sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  r := r || jsonb_build_object('nonmember_me', public.pulse_me());
  select count(*) into v from public.pulse_tasks;            r := r || jsonb_build_object('nonmember_tasks', v);
  select count(*) into v from public.pulse_offers;           r := r || jsonb_build_object('nonmember_offers', v);
  select count(*) into v from public.pulse_scenarios;        r := r || jsonb_build_object('nonmember_scenarios', v);
  select count(*) into v from public.pulse_people;           r := r || jsonb_build_object('nonmember_people', v);
  begin
    update public.pulse_tasks set title = 'x' where id = t_q1_001; get diagnostics v = row_count;
    r := r || jsonb_build_object('nonmember_update_rows', v);
  exception when others then r := r || jsonb_build_object('nonmember_update_error', sqlerrm); end;
  reset role;

  -- ============ 2. Mitch, password only (aal1): claims founder invite, no finance yet
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  v_json := public.pulse_me();
  r := r || jsonb_build_object('mitch_aal1_me', v_json - 'person_id');
  select count(*) into v from public.pulse_tasks;            r := r || jsonb_build_object('mitch_aal1_tasks', v);
  select count(*) into v from public.pulse_scenarios;        r := r || jsonb_build_object('mitch_aal1_scenarios', v);
  select count(*) into v from public.pulse_compensation;     r := r || jsonb_build_object('mitch_aal1_compensation', v);
  select count(*) into v from public.pulse_kpi_targets where visibility = 'founder'; r := r || jsonb_build_object('mitch_aal1_founder_kpis', v);
  reset role;

  -- ============ 3. Mitch with MFA (aal2): founder finance visible
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into v from public.pulse_scenarios;        r := r || jsonb_build_object('mitch_aal2_scenarios', v);
  select count(*) into v from public.pulse_compensation;     r := r || jsonb_build_object('mitch_aal2_compensation', v);
  select count(*) into v from public.pulse_kpi_targets where visibility = 'founder'; r := r || jsonb_build_object('mitch_aal2_founder_kpis', v);

  -- Task rules
  begin
    insert into public.pulse_task_dependencies(task_id, depends_on_id) values (t_q1_001, t_q1_004);
    r := r || jsonb_build_object('cycle', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('cycle_rejected', sqlerrm); end;
  begin
    update public.pulse_tasks set state = 'done' where id = t_q1_001;
    r := r || jsonb_build_object('done_without_evidence', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('done_without_evidence_rejected', sqlerrm); end;
  begin
    update public.pulse_tasks set state = 'in_progress' where id = t_q1_002;
    r := r || jsonb_build_object('start_with_open_dep', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('start_with_open_dep_rejected', sqlerrm); end;
  begin
    update public.pulse_tasks set state = 'blocked' where id = t_q1_001;
    r := r || jsonb_build_object('blocked_without_reason', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('blocked_without_reason_rejected', sqlerrm); end;
  update public.pulse_tasks set state = 'done', evidence = 'Catalog approved in founder meeting (test)' where id = t_q1_001;
  select state::text into v_txt from public.pulse_tasks where id = t_q1_001; r := r || jsonb_build_object('q1_001_after_done', v_txt);
  update public.pulse_tasks set state = 'in_progress' where id = t_q1_002;
  select state::text into v_txt from public.pulse_tasks where id = t_q1_002; r := r || jsonb_build_object('q1_002_unblocked_state', v_txt);
  reset role;
  select count(*) into v from public.pulse_notifications where kind = 'task_unblocked';
  r := r || jsonb_build_object('unblocked_notifications_created', v);

  -- ============ 4. Isaac (marketing) — simulate an active membership for `other`
  update public.pulse_people set user_id = other, status = 'active' where name = 'Isaac';
  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select count(*) into v from public.pulse_tasks;            r := r || jsonb_build_object('isaac_tasks', v);
  select count(*) into v from public.pulse_scenarios;        r := r || jsonb_build_object('isaac_scenarios', v);
  select count(*) into v from public.pulse_scenario_snapshots; r := r || jsonb_build_object('isaac_snapshots', v);
  select count(*) into v from public.pulse_compensation;     r := r || jsonb_build_object('isaac_compensation', v);
  select count(*) into v from public.pulse_payment_events;   r := r || jsonb_build_object('isaac_payments', v);
  select count(*) into v from public.pulse_kpi_targets where visibility = 'founder'; r := r || jsonb_build_object('isaac_founder_kpis', v);
  select count(*) into v from public.pulse_kpi_targets where visibility = 'team';    r := r || jsonb_build_object('isaac_team_kpis', v);
  select count(*) into v from public.pulse_activity where sensitive; r := r || jsonb_build_object('isaac_sensitive_activity', v);
  select count(*) into v from public.pulse_invites;          r := r || jsonb_build_object('isaac_invites', v);
  update public.pulse_tasks set title = title || ' (edited)' where id = t_q1_004; get diagnostics v = row_count;
  r := r || jsonb_build_object('isaac_update_others_task_rows', v);
  update public.pulse_tasks set priority = 'high' where id = t_q1_005; get diagnostics v = row_count;
  r := r || jsonb_build_object('isaac_update_own_task_rows', v);
  begin
    update public.pulse_tasks set owner_person_id = (select id from public.pulse_people where name = 'Carl') where id = t_q1_005;
    r := r || jsonb_build_object('isaac_reassign', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('isaac_reassign_rejected', sqlerrm); end;
  begin
    perform 1 from public.pulse_scenarios; insert into public.pulse_scenarios(name, kind, assumptions, months) values ('hack', 'custom', '{}', '[]');
    r := r || jsonb_build_object('isaac_insert_scenario', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('isaac_insert_scenario_rejected', sqlerrm); end;
  -- Isaac may propose a price change; he cannot approve it.
  v_approval := public.pulse_propose_offer_version('AG-SEO', 1597, 'monthly', '2027-04-01', 'test proposal');
  select payload_hash into v_hash from public.pulse_approvals where id = v_approval;
  r := r || jsonb_build_object('isaac_can_see_own_approval', v_hash is not null);
  begin
    perform public.pulse_decide_approval(v_approval, 'approve', 'self-approve', v_hash);
    r := r || jsonb_build_object('isaac_decide', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('isaac_decide_rejected', sqlerrm); end;
  begin
    perform public.pulse_invite((select id from public.pulse_people where name = 'Carl'), 'x@example.com', 'founder');
    r := r || jsonb_build_object('isaac_invite', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('isaac_invite_rejected', sqlerrm); end;
  reset role;

  -- ============ 5. Mitch approves with the exact payload hash; stale hash is refused
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  begin
    perform public.pulse_decide_approval(v_approval, 'approve', 'stale', 'not-the-hash');
    r := r || jsonb_build_object('stale_hash', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('stale_hash_rejected', sqlerrm); end;
  r := r || jsonb_build_object('approve_result', public.pulse_decide_approval(v_approval, 'approve', 'ok', v_hash));
  select approval_status into v_txt from public.pulse_offer_versions where offer_id = 'AG-SEO' and version = 2;
  r := r || jsonb_build_object('seo_v2_status', v_txt);
  select price_usd::text into v_txt from public.pulse_offer_versions where offer_id = 'AG-SEO' and version = 1;
  r := r || jsonb_build_object('seo_v1_price_unchanged', v_txt);
  begin
    update public.pulse_offer_versions set price_usd = 1 where offer_id = 'AG-SEO' and version = 2;
    get diagnostics v = row_count;
    r := r || jsonb_build_object('edit_approved_version_rows', v);
  exception when others then r := r || jsonb_build_object('edit_approved_version_rejected', sqlerrm); end;
  -- Mitch aal1 cannot decide
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  begin
    perform public.pulse_submit_offer_version((select id from public.pulse_offer_versions where offer_id = 'TLD-ACQ' and version = 1));
    perform public.pulse_decide_approval((select id from public.pulse_approvals where entity_id = (select id::text from public.pulse_offer_versions where offer_id = 'TLD-ACQ' and version = 1)), 'approve', null,
      (select payload_hash from public.pulse_approvals where entity_id = (select id::text from public.pulse_offer_versions where offer_id = 'TLD-ACQ' and version = 1)));
    r := r || jsonb_build_object('aal1_decide', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('aal1_decide_rejected', sqlerrm); end;
  reset role;

  -- ============ 6. Fixture J: one provider event posts once
  insert into public.pulse_payment_events(provider, external_id, amount, currency, occurred_at) values ('test', 'evt_1', 3500, 'USD', now());
  begin
    insert into public.pulse_payment_events(provider, external_id, amount, currency, occurred_at) values ('test', 'evt_1', 3500, 'USD', now());
    r := r || jsonb_build_object('duplicate_webhook', 'NOT REJECTED');
  exception when unique_violation then r := r || jsonb_build_object('duplicate_webhook_rejected', true); end;
  insert into public.pulse_payment_events(provider, external_id, amount, currency, occurred_at) values ('test', 'evt_1', 3500, 'USD', now())
    on conflict (provider, external_id) do nothing;
  select count(*) into v from public.pulse_payment_events where provider = 'test'; r := r || jsonb_build_object('payment_rows_after_retries', v);

  -- Audit trail is append-only
  begin
    delete from public.pulse_activity where id = (select min(id) from public.pulse_activity);
    r := r || jsonb_build_object('audit_delete', 'NOT REJECTED');
  exception when others then r := r || jsonb_build_object('audit_delete_rejected', sqlerrm); end;

  raise exception 'PULSE_TEST_RESULTS %', r::text;
end $$;
