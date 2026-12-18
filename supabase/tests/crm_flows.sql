-- PULSE HQ Customers & Sales tests, per persona. Everything rolls back; results come back in the error text.
-- Replace :mitch (a founder login) and :other (a non-member login) before running.
do $$
declare
  r jsonb := '{}';
  v int; v_txt text; v_json jsonb;
  mitch uuid := ':mitch';
  other uuid := ':other';
  sammy uuid; isaac uuid; carl uuid; mitch_pid uuid;
  acc uuid; acc2 uuid; con uuid; opp uuid; opp_key text; eng uuid; col uuid; t_pay uuid; t_next uuid;
  as_sammy text := json_build_object('sub', ':other', 'role', 'authenticated', 'aal', 'aal1')::text;
begin
  select id into sammy from public.pulse_people where name = 'Sammy';
  select id into isaac from public.pulse_people where name = 'Isaac';
  select id into carl from public.pulse_people where name = 'Carl';
  as_sammy := replace(as_sammy, ':other', other::text);
  -- Make sure Mitch is an active founder in this transaction and Sammy uses the test login.
  update public.pulse_people set user_id = mitch, status = 'active' where name = 'Mitch' returning id into mitch_pid;
  update public.pulse_people set user_id = other, status = 'active' where id = sammy;

  -- ================= Sammy (sales)
  perform set_config('request.jwt.claims', as_sammy, true);
  set local role authenticated;
  insert into public.pulse_accounts(name, kind, created_by) values ('Test MLO Team', 'team', sammy) returning id into acc;
  select owner_person_id = sammy into v_txt from public.pulse_accounts where id = acc;
  r := r || jsonb_build_object('sammy_add_account_owned_by_self', v_txt);
  begin
    insert into public.pulse_accounts(name, owner_person_id, created_by) values ('Not mine', carl, sammy);
    r := r || jsonb_build_object('sammy_add_for_carl', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_add_for_carl', sqlerrm); end;
  begin
    insert into public.pulse_contacts(account_id, full_name, email, consent_marketing, created_by) values (acc, 'Pat Example', 'pat@example.com', 'granted', sammy);
    r := r || jsonb_build_object('consent_without_source', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('consent_without_source', sqlerrm); end;
  insert into public.pulse_contacts(account_id, full_name, email, consent_marketing, consent_source, is_primary, created_by)
  values (acc, 'Pat Example', 'Pat@Example.com ', 'granted', 'Workshop registration form', true, sammy) returning id into con;
  select email into v_txt from public.pulse_contacts where id = con;
  r := r || jsonb_build_object('email_normalised', v_txt);

  opp_key := public.pulse_next_deal_key();
  insert into public.pulse_opportunities(key, account_id, contact_id, offer_id, pipeline, source, quoted_amount, created_by)
  values (opp_key, acc, con, 'TLD-ACQ', 'acquisition', 'workshop', 3500, sammy) returning id into opp;
  r := r || jsonb_build_object('deal_key', opp_key);
  begin
    insert into public.pulse_opportunities(key, account_id, offer_id, pipeline, created_by) values ('D-X1', acc, 'CM-CA', 'other', sammy);
    r := r || jsonb_build_object('conquer_deal', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('conquer_deal', sqlerrm); end;
  begin
    update public.pulse_opportunities set stage = 'won' where id = opp;
    r := r || jsonb_build_object('won_directly', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('won_directly', sqlerrm); end;
  begin
    update public.pulse_opportunities set stage = 'booked' where id = opp;
    r := r || jsonb_build_object('booked_no_date', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('booked_no_date', sqlerrm); end;
  update public.pulse_opportunities set stage = 'workshop' where id = opp;
  update public.pulse_opportunities set stage = 'booked', call_at = '2027-01-04 15:00-05' where id = opp;
  update public.pulse_opportunities set no_shows = no_shows + 1, call_at = '2027-01-06 15:00-05' where id = opp;
  update public.pulse_opportunities set stage = 'held' where id = opp;
  begin
    update public.pulse_opportunities set owner_person_id = carl where id = opp;
    r := r || jsonb_build_object('sammy_reassign_deal', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_reassign_deal', sqlerrm); end;

  eng := public.pulse_win_opportunity(opp, 3200, '2027-01-07');
  select stage into v_txt from public.pulse_opportunities where id = opp; r := r || jsonb_build_object('stage_after_win', v_txt);
  select jsonb_build_object('sold', sold_amount, 'catalog', catalog_price_at_sale, 'catalog_status', catalog_status_at_sale, 'billing', billing)
    into v_json from public.pulse_engagements where id = eng;
  r := r || jsonb_build_object('engagement', v_json);
  select count(*) into v from public.pulse_tasks where engagement_id = eng; r := r || jsonb_build_object('onboarding_tasks', v);
  select count(*) into v from public.pulse_task_dependencies d join public.pulse_tasks t on t.id = d.task_id where t.engagement_id = eng;
  r := r || jsonb_build_object('onboarding_deps', v);
  select string_agg(p.name, ',' order by t.due_date, t.key) into v_txt from public.pulse_tasks t join public.pulse_people p on p.id = t.owner_person_id where t.engagement_id = eng;
  r := r || jsonb_build_object('onboarding_owners', v_txt);
  select status into v_txt from public.pulse_accounts where id = acc; r := r || jsonb_build_object('account_status_after_win', v_txt);
  select (select name from public.pulse_people where id = success_person_id) into v_txt from public.pulse_accounts where id = acc; r := r || jsonb_build_object('account_success_after_win', v_txt);
  begin
    update public.pulse_engagements set sold_amount = 1 where id = eng;
    r := r || jsonb_build_object('edit_sold_price', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('edit_sold_price', sqlerrm); end;
  begin
    perform public.pulse_win_opportunity(opp, 1, '2027-01-07');
    r := r || jsonb_build_object('win_twice', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('win_twice', sqlerrm); end;
  begin
    update public.pulse_opportunities set stage = 'held' where id = opp;
    r := r || jsonb_build_object('reopen_won', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('reopen_won', sqlerrm); end;

  insert into public.pulse_collections(account_id, engagement_id, opportunity_id, amount, received_on, method, reference, status)
  values (acc, eng, opp, 3200, '2027-01-07', 'card', 'ch_test', 'confirmed') returning id into col;
  select status into v_txt from public.pulse_collections where id = col; r := r || jsonb_build_object('sales_entered_status', v_txt);
  begin
    update public.pulse_collections set status = 'confirmed' where id = col;
    r := r || jsonb_build_object('sammy_self_confirm', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_self_confirm', sqlerrm); end;
  begin
    perform public.pulse_decide_collection(col, 'confirm', null);
    r := r || jsonb_build_object('sammy_rpc_confirm', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_rpc_confirm', sqlerrm); end;
  select count(*) into v from public.pulse_opportunity_events where opportunity_id = opp; r := r || jsonb_build_object('stage_events', v);
  select count(*) into v from public.pulse_engagements; r := r || jsonb_build_object('sammy_sees_engagements', v);
  select count(*) into v from public.pulse_activity where entity_type in ('contact','collection'); r := r || jsonb_build_object('sammy_sees_pii_audit', v);
  reset role;

  -- ================= Mitch (founder, 2FA)
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  insert into public.pulse_accounts(name, kind, owner_person_id, success_person_id, created_by) values ('Founder-only brokerage', 'brokerage', mitch_pid, carl, mitch_pid) returning id into acc2;
  select count(*) into v from public.pulse_accounts; r := r || jsonb_build_object('mitch_sees_accounts', v);
  select count(*) into v from public.pulse_collections where status = 'unconfirmed'; r := r || jsonb_build_object('mitch_payments_to_confirm', v);
  begin
    perform public.pulse_decide_collection(col, 'reject', '');
    r := r || jsonb_build_object('reject_without_reason', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('reject_without_reason', sqlerrm); end;
  v_txt := public.pulse_decide_collection(col, 'confirm', null); r := r || jsonb_build_object('mitch_confirm', v_txt);
  select state into v_txt from public.pulse_tasks where engagement_id = eng and step_kind = 'payment';
  r := r || jsonb_build_object('payment_step_state', v_txt);
  begin
    perform public.pulse_decide_collection(col, 'reject', 'oops');
    r := r || jsonb_build_object('decide_twice', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('decide_twice', sqlerrm); end;
  select count(*) into v from public.pulse_activity where entity_type = 'collection'; r := r || jsonb_build_object('mitch_sees_collection_audit', v);
  reset role;
  select count(*) into v from public.pulse_notifications n join public.pulse_people p on p.id = n.recipient_person_id
   where p.name = 'Carl' and n.kind = 'task_unblocked'; r := r || jsonb_build_object('carl_unblocked_notice', v);
  select count(*) into v from public.pulse_notifications where kind = 'payment_confirmed' and recipient_person_id = sammy;
  r := r || jsonb_build_object('sammy_told_confirmed', v);

  -- ================= Sammy again: can't see Mitch's account; import is idempotent
  perform set_config('request.jwt.claims', as_sammy, true);
  set local role authenticated;
  select count(*) into v from public.pulse_accounts where id = acc2; r := r || jsonb_build_object('sammy_sees_unassigned_account', v);
  v_json := public.pulse_import_contacts('[
     {"full_name":"Alex Import","email":"alex@example.com","organization":"Alex Mortgage Team","region":"ON","country":"ca"},
     {"full_name":"Bea Import","email":"bea@example.com"},
     {"full_name":"Pat Duplicate","email":"pat@example.com"},
     {"full_name":"","email":"blank@example.com"}]'::jsonb, 'csv');
  r := r || jsonb_build_object('import_first', v_json);
  v_json := public.pulse_import_contacts('[
     {"full_name":"Alex Import","email":"ALEX@example.com"},
     {"full_name":"Bea Import","email":"bea@example.com"}]'::jsonb, 'csv');
  r := r || jsonb_build_object('import_again', v_json);
  select consent_marketing into v_txt from public.pulse_contacts where email = 'alex@example.com'; r := r || jsonb_build_object('imported_consent', v_txt);
  reset role;

  -- ================= Isaac (marketing) has an onboarding task on the first account
  update public.pulse_people set user_id = null where id = sammy;
  update public.pulse_people set user_id = other, status = 'active' where id = isaac;
  set local role authenticated;
  select count(*) into v from public.pulse_accounts; r := r || jsonb_build_object('isaac_sees_accounts', v);
  select count(*) into v from public.pulse_collections; r := r || jsonb_build_object('isaac_sees_payments', v);
  update public.pulse_accounts set notes = 'edited by Isaac' where id = acc;
  get diagnostics v = row_count; r := r || jsonb_build_object('isaac_edit_account_rows', v);
  reset role;

  raise exception 'PULSE_TEST_RESULTS %', r::text;
end $$;
