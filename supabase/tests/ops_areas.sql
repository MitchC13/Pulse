-- PULSE HQ Marketing / Partners / Events / Reports / Tech / Settings tests.
-- Everything rolls back; results come back in the error text.
-- Replace :mitch (a founder login) and :other (a second login that plays Isaac, Sammy and Jervis) before running.
do $$
declare
  r jsonb := '{}';
  v int; v_txt text; v_json jsonb; v_num numeric; v_bool boolean;
  mitch uuid := ':mitch';
  other uuid := ':other';
  mitch_pid uuid; isaac uuid; sammy uuid; jervis uuid;
  camp uuid; appr uuid; hash text; item uuid; ws uuid; ws_past uuid; partner uuid; ag uuid; acc uuid; opp uuid; eng uuid;
  ev uuid; ev_past uuid; tool uuid;
begin
  update public.pulse_people set user_id = mitch, status = 'active' where name = 'Mitch' returning id into mitch_pid;
  select id into isaac from public.pulse_people where name = 'Isaac';
  select id into sammy from public.pulse_people where name = 'Sammy';
  select id into jervis from public.pulse_people where name = 'Jervis';
  update public.pulse_people set status = 'active' where id in (isaac, sammy, jervis);

  -- ================================================================ Isaac (marketing)
  update public.pulse_people set user_id = other where id = isaac;
  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  insert into public.pulse_notification_prefs(person_id, kind, muted) values (isaac, 'approval_decided', true);
  insert into public.pulse_campaigns(name, platform, pipeline, currency, owner_person_id, created_by)
    values ('Acq webinar Jan', 'meta', 'acquisition', 'CAD', isaac, isaac) returning id into camp;
  begin
    update public.pulse_campaigns set status = 'live' where id = camp;
    r := r || jsonb_build_object('live_without_budget', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('live_without_budget', sqlerrm); end;
  begin
    perform public.pulse_propose_budget('campaign', camp, 3000, 'USD', 'monthly', '2026-12-01', null);
    r := r || jsonb_build_object('budget_wrong_currency', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('budget_wrong_currency', sqlerrm); end;
  appr := public.pulse_propose_budget('campaign', camp, 3000, 'CAD', 'monthly', '2026-12-01', 'January test');
  begin
    perform public.pulse_propose_budget('campaign', camp, 4000, 'CAD', 'monthly', '2026-12-01', null);
    r := r || jsonb_build_object('second_pending_budget', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('second_pending_budget', sqlerrm); end;
  begin
    insert into public.pulse_campaign_spend(campaign_id, week_start, spend, currency, entered_by) values (camp, '2027-01-04', 100, 'CAD', isaac);
    r := r || jsonb_build_object('future_spend', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('future_spend', sqlerrm); end;
  insert into public.pulse_campaign_spend(campaign_id, week_start, spend, currency, leads, entered_by) values (camp, '2026-12-07', 412.50, 'USD', 9, isaac);
  select currency into v_txt from public.pulse_campaign_spend where campaign_id = camp;
  r := r || jsonb_build_object('spend_currency_forced', v_txt);
  -- Content: Isaac creates for Sammy and approves.
  insert into public.pulse_content_items(title, channel, owner_person_id, status, caption, created_by)
    values ('Workshop teaser reel', 'instagram', sammy, 'approved', 'Join Tuesday', isaac) returning id into item;
  select approved_by = isaac into v_bool from public.pulse_content_items where id = item;
  r := r || jsonb_build_object('content_approved_by_isaac', v_bool);
  begin
    update public.pulse_content_items set status = 'scheduled' where id = item;
    r := r || jsonb_build_object('schedule_without_date', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('schedule_without_date', sqlerrm); end;
  insert into public.pulse_workshops(kind, title, starts_at, host_person_id, created_by)
    values ('acquisition', 'Acquisition workshop', now() + interval '5 days', mitch_pid, isaac) returning id into ws;
  insert into public.pulse_workshops(kind, title, starts_at, host_person_id, created_by)
    values ('acquisition', 'Acquisition workshop', now() - interval '2 days', mitch_pid, isaac) returning id into ws_past;
  begin
    update public.pulse_workshops set status = 'held' where id = ws;
    r := r || jsonb_build_object('held_in_future', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('held_in_future', sqlerrm); end;
  reset role;

  -- ================================================================ Sammy (sales)
  update public.pulse_people set user_id = null where id = isaac;
  update public.pulse_people set user_id = other where id = sammy;
  set local role authenticated;
  select count(*) into v from public.pulse_campaigns; r := r || jsonb_build_object('sammy_sees_campaigns', v);
  select count(*) into v from public.pulse_campaign_spend; r := r || jsonb_build_object('sammy_sees_spend', v);
  select count(*) into v from public.pulse_budgets; r := r || jsonb_build_object('sammy_sees_budgets', v);
  begin
    insert into public.pulse_content_items(title, channel, created_by) values ('x', 'blog', sammy);
    r := r || jsonb_build_object('sammy_creates_content', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_creates_content', sqlerrm); end;
  update public.pulse_content_items set caption = 'Join us Tuesday!' where id = item;
  select status into v_txt from public.pulse_content_items where id = item;
  r := r || jsonb_build_object('owner_edit_sends_back', v_txt);
  begin
    update public.pulse_content_items set status = 'approved' where id = item;
    r := r || jsonb_build_object('sammy_approves', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_approves', sqlerrm); end;
  begin
    update public.pulse_workshops set status = 'held', registered = 10, attended = 12 where id = ws_past;
    r := r || jsonb_build_object('attended_over_registered', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('attended_over_registered', sqlerrm); end;
  update public.pulse_workshops set status = 'held', registered = 40, attended = 18, booked = 6 where id = ws_past;
  r := r || jsonb_build_object('sammy_records_workshop', 'ok');
  -- Partners
  insert into public.pulse_partners(name, owner_person_id, fit, created_by) values ('Test Brokerage', sammy, '{"network":true,"leadership":false}', sammy)
    returning id into partner;
  begin
    update public.pulse_partners set fit = '{"vibes":true}' where id = partner;
    r := r || jsonb_build_object('unknown_fit_key', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('unknown_fit_key', sqlerrm); end;
  begin
    update public.pulse_partners set status = 'pilot' where id = partner;
    r := r || jsonb_build_object('pilot_without_terms', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('pilot_without_terms', sqlerrm); end;
  begin
    update public.pulse_partners set agreement_status = 'approved' where id = partner;
    r := r || jsonb_build_object('sammy_sets_agreement', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_sets_agreement', sqlerrm); end;
  begin
    perform public.pulse_propose_partner_agreement(partner, 'distribution', 'co_sell', 0.2, null, 'USD', '2026-01-01', null, 'x', null);
    r := r || jsonb_build_object('sammy_proposes_terms', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_proposes_terms', sqlerrm); end;
  begin
    perform public.pulse_partner_commissions(partner);
    r := r || jsonb_build_object('sammy_reads_commission', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_reads_commission', sqlerrm); end;
  begin
    insert into public.pulse_events(name, created_by) values ('Sammy party', sammy);
    r := r || jsonb_build_object('sammy_creates_event', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_creates_event', sqlerrm); end;
  begin
    insert into public.pulse_tools(name, created_by) values ('Sammy tool', sammy);
    r := r || jsonb_build_object('sammy_adds_tool', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_adds_tool', sqlerrm); end;
  -- A partner-sourced deal (sales owns it).
  insert into public.pulse_accounts(name, kind, created_by) values ('Partner Agent', 'individual', sammy) returning id into acc;
  insert into public.pulse_opportunities(key, account_id, offer_id, pipeline, source, created_by, partner_id, workshop_id, campaign_id)
    values ('D-P1', acc, 'TLD-ACQ', 'acquisition', 'partner', sammy, partner, ws_past, camp) returning id into opp;
  v_json := public.pulse_attribution_counts();
  r := r || jsonb_build_object('attribution_partner', v_json -> 'partner' -> partner::text);
  v_json := public.pulse_report('pipeline', '2026-01-01', '2026-12-31');
  r := r || jsonb_build_object('sammy_pipeline_report', v_json -> 'by_pipeline');
  begin
    perform public.pulse_report('collections', '2026-01-01', '2026-12-31');
    r := r || jsonb_build_object('sammy_collections_report', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_collections_report', sqlerrm); end;
  begin
    update public.pulse_report_access set roles = array['sales'] where report_key = 'collections';
    get diagnostics v = row_count;
    r := r || jsonb_build_object('sammy_shares_report_rows', v);
  exception when others then r := r || jsonb_build_object('sammy_shares_report_rows', sqlerrm); end;
  reset role;

  -- ================================================================ Mitch without two-factor
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  begin
    perform public.pulse_report('pipeline', '2026-01-01', '2026-12-31');
    r := r || jsonb_build_object('mitch_aal1_report', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('mitch_aal1_report', sqlerrm); end;
  select count(*) into v from public.pulse_partner_agreements; r := r || jsonb_build_object('mitch_aal1_sees_terms', v);
  reset role;

  -- ================================================================ Mitch (founder, two-factor)
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  select payload_hash into hash from public.pulse_approvals where id = appr;
  r := r || jsonb_build_object('approve_budget', public.pulse_decide_approval(appr, 'approve', null, hash) ->> 'status');
  select count(*) into v from public.pulse_notifications where recipient_person_id = isaac and kind = 'approval_decided';
  r := r || jsonb_build_object('muted_notification_rows', v);
  update public.pulse_campaigns set status = 'live' where id = camp;
  r := r || jsonb_build_object('live_after_budget', 'ok');
  begin
    update public.pulse_campaigns set currency = 'USD' where id = camp;
    r := r || jsonb_build_object('currency_change_after_spend', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('currency_change_after_spend', sqlerrm); end;
  -- Partner terms
  begin
    perform public.pulse_propose_partner_agreement(partner, 'distribution', 'co_sell', 0.2, 2800, 'USD', '2026-01-01', null, 'both', null);
    r := r || jsonb_build_object('cosell_and_bulk', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('cosell_and_bulk', left(sqlerrm, 60)); end;
  appr := public.pulse_propose_partner_agreement(partner, 'distribution', 'co_sell', 0.2, null, 'USD', '2026-01-01', null, '20% on collected implementation revenue', null);
  select agreement_status into v_txt from public.pulse_partners where id = partner; r := r || jsonb_build_object('status_while_pending', v_txt);
  select payload_hash into hash from public.pulse_approvals where id = appr;
  r := r || jsonb_build_object('approve_terms_v1', public.pulse_decide_approval(appr, 'approve', null, hash) ->> 'status');
  begin
    perform public.pulse_propose_partner_agreement(partner, 'distribution', 'co_sell', 0.15, null, 'USD', '2025-12-01', null, 'earlier', null);
    r := r || jsonb_build_object('terms_before_current', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('terms_before_current', sqlerrm); end;
  appr := public.pulse_propose_partner_agreement(partner, 'distribution', 'co_sell', 0.15, null, 'USD', '2026-06-01', null, '15% from June', null);
  select payload_hash into hash from public.pulse_approvals where id = appr;
  r := r || jsonb_build_object('approve_terms_v2', public.pulse_decide_approval(appr, 'approve', null, hash) ->> 'status');
  select status || ' until ' || end_date into v_txt from public.pulse_partner_agreements where partner_id = partner and version = 1;
  r := r || jsonb_build_object('terms_v1_now', v_txt);
  -- Win the partner deal and record two confirmed payments, one under each set of terms.
  eng := public.pulse_win_opportunity(opp, 3500, '2026-02-15');
  reset role;
  perform set_config('pulse.collection_exec', 'on', true);
  insert into public.pulse_collections(account_id, engagement_id, opportunity_id, amount, currency, received_on, status)
    values (acc, eng, opp, 3500, 'USD', '2026-03-01', 'confirmed'), (acc, eng, opp, 1000, 'USD', '2026-07-01', 'confirmed');
  perform set_config('pulse.collection_exec', 'off', true);
  set local role authenticated;
  v_json := public.pulse_partner_commissions(partner);
  r := r || jsonb_build_object('commission_totals', v_json -> 'totals');
  -- Events
  insert into public.pulse_events(name, owner_person_id, host_person_id, created_by) values ('Spring dinner', mitch_pid, mitch_pid, mitch_pid) returning id into ev;
  begin
    update public.pulse_events set status = 'go', starts_at = now() + interval '90 days' where id = ev;
    r := r || jsonb_build_object('go_without_budget', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('go_without_budget', sqlerrm); end;
  begin
    perform public.pulse_propose_budget('event', ev, 5000, 'USD', 'monthly', '2026-12-18', null);
    r := r || jsonb_build_object('event_monthly_budget', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('event_monthly_budget', sqlerrm); end;
  appr := public.pulse_propose_budget('event', ev, 5000, 'USD', 'total', '2026-12-18', null);
  select payload_hash into hash from public.pulse_approvals where id = appr;
  perform public.pulse_decide_approval(appr, 'approve', null, hash);
  begin
    update public.pulse_events set status = 'go' where id = ev;
    r := r || jsonb_build_object('go_without_date', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('go_without_date', sqlerrm); end;
  update public.pulse_events set status = 'go', starts_at = '2027-03-25 18:00-04' where id = ev;
  select go_decided_by = mitch_pid into v_bool from public.pulse_events where id = ev; r := r || jsonb_build_object('go_recorded', v_bool);
  begin
    insert into public.pulse_event_rsvps(event_id, guest_name, status, created_by) values (ev, 'Early bird', 'attended', mitch_pid);
    r := r || jsonb_build_object('attended_before_event', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('attended_before_event', sqlerrm); end;
  insert into public.pulse_event_rsvps(event_id, guest_name, guest_email, status, created_by) values (ev, 'Guest One', 'g1@example.com', 'yes', mitch_pid);
  r := r || jsonb_build_object('checklist_tasks', public.pulse_event_checklist(ev));
  select min(due_date) || ' .. ' || max(due_date) into v_txt from public.pulse_tasks where event_id = ev;
  r := r || jsonb_build_object('checklist_dates', v_txt);
  begin
    perform public.pulse_event_checklist(ev);
    r := r || jsonb_build_object('checklist_twice', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('checklist_twice', sqlerrm); end;
  insert into public.pulse_events(name, owner_person_id, starts_at, created_by) values ('Past mixer', mitch_pid, now() - interval '3 days', mitch_pid) returning id into ev_past;
  insert into public.pulse_event_rsvps(event_id, guest_name, status, consent_followup, created_by) values
    (ev_past, 'Came and agreed', 'attended', 'granted', mitch_pid),
    (ev_past, 'Came, no consent', 'attended', 'declined', mitch_pid),
    (ev_past, 'Did not come', 'no_show', 'granted', mitch_pid);
  r := r || jsonb_build_object('followups_first', public.pulse_event_followups(ev_past), 'followups_again', public.pulse_event_followups(ev_past));
  -- Reports
  v_json := public.pulse_report('collections', '2026-01-01', '2026-12-31', true);
  r := r || jsonb_build_object('collections_by_month', v_json -> 'by_month');
  select count(*) into v from public.pulse_activity where entity_type = 'report' and action = 'export';
  r := r || jsonb_build_object('export_audited', v);
  v_json := public.pulse_report('marketing', '2026-12-01', '2026-12-31');
  r := r || jsonb_build_object('marketing_campaign', (v_json -> 'by_campaign' -> 0) - 'id' - 'name');
  v_json := public.pulse_report('workshops', '2026-12-01', '2026-12-31');
  r := r || jsonb_build_object('workshop_row', (v_json -> 'rows' -> 0) - 'id' - 'date' - 'title');
  begin
    perform public.pulse_report('pipeline', '2026-12-31', '2026-01-01');
    r := r || jsonb_build_object('backwards_range', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('backwards_range', sqlerrm); end;
  update public.pulse_report_access set roles = array['sales'] where report_key = 'collections';
  -- Templates
  begin
    update public.pulse_delivery_templates set steps = '[{"title":"x","owner":"nobody"}]' where offer_id = '_event';
    r := r || jsonb_build_object('bad_template_owner', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('bad_template_owner', sqlerrm); end;
  reset role;

  -- ================================================================ Sammy after sharing
  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  v_json := public.pulse_report('collections', '2026-01-01', '2026-12-31');
  r := r || jsonb_build_object('sammy_collections_after_share', jsonb_array_length(v_json -> 'by_month'));
  select count(*) into v from public.pulse_event_rsvps; r := r || jsonb_build_object('sammy_sees_rsvps', v);
  select count(*) into v from public.pulse_partner_agreements; r := r || jsonb_build_object('sammy_sees_terms', v);
  update public.pulse_partners set status = 'pilot', pilot_start = '2026-02-01' where id = partner;
  r := r || jsonb_build_object('pilot_after_terms', 'ok');
  reset role;

  -- ================================================================ Jervis (technology)
  update public.pulse_people set user_id = null where id = sammy;
  update public.pulse_people set user_id = other where id = jervis;
  set local role authenticated;
  insert into public.pulse_tools(name, category, owner_person_id, renewal_date, created_by) values ('HighLevel', 'crm', isaac, '2027-02-01', jervis) returning id into tool;
  insert into public.pulse_tool_costs(tool_id, billing, amount, currency, effective_date, entered_by) values (tool, 'monthly', 297, 'USD', '2026-01-01', jervis);
  begin
    insert into public.pulse_tool_costs(tool_id, billing, amount, currency, effective_date, entered_by) values (tool, 'free', 10, 'USD', '2026-02-01', jervis);
    r := r || jsonb_build_object('free_with_cost', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('free_with_cost', left(sqlerrm, 50)); end;
  perform public.pulse_tool_renewal_task(tool);
  select owner_person_id = isaac into v_bool from public.pulse_tasks where tool_id = tool; r := r || jsonb_build_object('renewal_task_owner_isaac', v_bool);
  begin
    perform public.pulse_tool_renewal_task(tool);
    r := r || jsonb_build_object('renewal_twice', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('renewal_twice', sqlerrm); end;
  begin
    insert into public.pulse_integration_checks(provider, item, evidence) values ('HighLevel', 'Made-up step', 'x');
    r := r || jsonb_build_object('check_unknown_item', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('check_unknown_item', sqlerrm); end;
  insert into public.pulse_integration_checks(provider, item, evidence) values ('HighLevel', 'Confirm GHL subaccounts', 'Two subaccounts: TLD and Agency');
  v_json := public.pulse_report('tech', '2026-01-01', '2027-12-31');
  r := r || jsonb_build_object('tech_run_rate', v_json -> 'run_rate');
  begin
    select count(*) into v from public.pulse_campaign_spend;
    r := r || jsonb_build_object('jervis_sees_spend', v);
  exception when others then r := r || jsonb_build_object('jervis_sees_spend', sqlerrm); end;
  reset role;

  -- ================================================================ Isaac can't read tool costs
  update public.pulse_people set user_id = null where id = jervis;
  update public.pulse_people set user_id = other where id = isaac;
  set local role authenticated;
  select count(*) into v from public.pulse_tool_costs; r := r || jsonb_build_object('isaac_sees_tool_costs', v);
  select count(*) into v from public.pulse_tools; r := r || jsonb_build_object('isaac_sees_tools', v);
  reset role;

  raise exception 'PULSE_TEST_RESULTS %', r;
end $$;
