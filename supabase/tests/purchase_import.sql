-- PULSE HQ past-purchase import tests. Everything rolls back; results come back in the error text.
-- Replace :mitch (a founder login) and :other (a non-member login) before running.
do $$
declare
  r jsonb := '{}';
  v int; v_txt text; v_json jsonb; v_num numeric;
  mitch uuid := ':mitch';
  other uuid := ':other';
  sammy uuid; mitch_pid uuid; acc uuid;
  batch jsonb;
begin
  select id into sammy from public.pulse_people where name = 'Sammy';
  update public.pulse_people set user_id = mitch, status = 'active' where name = 'Mitch' returning id into mitch_pid;
  update public.pulse_people set user_id = other, status = 'active' where id = sammy;

  batch := '[
    {"key":"sub_1","customer":{"name":"Jo Lender","email":"JO@example.com","external_id":"cus_1"},"offer_id":"TLD-COACH",
     "start_date":"2025-01-15","sold_amount":297,"currency":"CAD","status":"active",
     "payments":[{"key":"ch_1","amount":297,"received_on":"2025-01-15","method":"card","reference":"ch_1"},
                 {"key":"ch_2","amount":297,"received_on":"2025-02-15","method":"card","reference":"ch_2"}]},
    {"key":"inv_9","customer":{"name":"New Onb","email":"onb@example.com"},"offer_id":"TLD-ACQ",
     "start_date":"2026-12-01","sold_amount":3500,"currency":"USD","status":"onboarding",
     "payments":[{"key":"ch_3","amount":3500,"received_on":"2026-12-01"}]},
    {"key":"bad_1","customer":{"name":"Bad Offer"},"offer_id":"NOPE","start_date":"2025-01-01","sold_amount":1,"payments":[]},
    {"key":"bad_2","customer":{"name":"Bad Pay","email":"badpay@example.com"},"offer_id":"TLD-EXP","start_date":"2025-01-01","sold_amount":500,
     "payments":[{"key":"ch_ok","amount":500,"received_on":"2025-01-01"},{"key":"ch_bad","amount":-5,"received_on":"2025-01-01"}]},
    {"key":"cq","customer":{"name":"Mortgage"},"offer_id":"CM-CA","start_date":"2025-01-01","sold_amount":1,"payments":[]}
  ]';

  -- ================= Sammy (sales) can't import purchases
  perform set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  begin
    perform public.pulse_import_purchases(batch, 'stripe');
    r := r || jsonb_build_object('sammy_import', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('sammy_import', sqlerrm); end;
  reset role;

  -- ================= Mitch without two-factor
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  set local role authenticated;
  begin
    perform public.pulse_import_purchases(batch, 'stripe');
    r := r || jsonb_build_object('mitch_aal1_import', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('mitch_aal1_import', sqlerrm); end;
  reset role;

  -- ================= Mitch with two-factor
  perform set_config('request.jwt.claims', json_build_object('sub', mitch, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  v_json := public.pulse_import_purchases(batch, 'stripe');
  r := r || jsonb_build_object('first_run', v_json - 'possible_duplicates' - 'errors',
    'first_errors', (select jsonb_agg(e ->> 'error') from jsonb_array_elements(v_json -> 'errors') e));
  -- No half-imported purchase: the failed one left no customer, sale or payment behind.
  select count(*) into v from public.pulse_contacts where email = 'badpay@example.com';
  r := r || jsonb_build_object('bad_purchase_left_customer', v);
  select count(*) into v from public.pulse_collections where external_id = 'ch_ok';
  r := r || jsonb_build_object('bad_purchase_left_payment', v);

  select account_id into acc from public.pulse_contacts where email = 'jo@example.com';
  select status || '/' || owner_person_id::text into v_txt from public.pulse_accounts where id = acc;
  r := r || jsonb_build_object('jo_account', replace(v_txt, mitch_pid::text, 'mitch'));
  select sum(amount) into v_num from public.pulse_collections where account_id = acc and status = 'confirmed';
  r := r || jsonb_build_object('jo_collected_confirmed', v_num);
  select count(*) into v from public.pulse_tasks t join public.pulse_engagements e on e.id = t.engagement_id where e.external_id = 'sub_1';
  r := r || jsonb_build_object('active_sub_tasks', v);
  select count(*) || ' tasks, payment step ' || max(case when t.step_kind = 'payment' then t.state::text end)
         || ', first due ' || (min(t.due_date) = current_date)::text
    into v_txt from public.pulse_tasks t join public.pulse_engagements e on e.id = t.engagement_id where e.external_id = 'inv_9';
  r := r || jsonb_build_object('onboarding_import', v_txt);
  select count(*) into v from public.pulse_notifications where kind = 'payment_to_confirm';
  r := r || jsonb_build_object('payment_to_confirm_notices', v);

  -- Re-running the same file changes nothing.
  v_json := public.pulse_import_purchases(batch, 'stripe');
  r := r || jsonb_build_object('second_run', v_json - 'possible_duplicates' - 'errors' - 'collected');

  -- The same payment exported from QuickBooks is flagged, not counted twice; a new month is added.
  v_json := public.pulse_import_purchases('[{"key":"qb_sub_1","customer":{"name":"Jo Lender","email":"jo@example.com"},"offer_id":"TLD-COACH",
     "start_date":"2025-01-15","sold_amount":297,"currency":"CAD","status":"active",
     "payments":[{"key":"QB-1001","amount":297,"received_on":"2025-02-15"},{"key":"QB-1002","amount":297,"received_on":"2025-03-15"}]}]', 'quickbooks');
  r := r || jsonb_build_object('qbo_overlap', v_json - 'errors');
  -- QuickBooks without an email: matched by name; a later installment joins the same sale.
  v_json := public.pulse_import_purchases('[{"key":"qb_onb","customer":{"name":"new onb"},"offer_id":"TLD-ACQ",
     "start_date":"2026-12-10","sold_amount":3500,"currency":"USD","status":"onboarding",
     "payments":[{"key":"QB-2001","amount":1000,"received_on":"2026-12-10"}]}]', 'quickbooks');
  r := r || jsonb_build_object('qbo_by_name', v_json - 'errors' - 'possible_duplicates' - 'collected');
  select count(*) into v from public.pulse_accounts where lower(name) = 'new onb';
  r := r || jsonb_build_object('qbo_by_name_accounts', v);
  select count(*) into v from public.pulse_tasks t join public.pulse_engagements e on e.id = t.engagement_id
   where e.account_id = (select account_id from public.pulse_contacts where email = 'onb@example.com');
  r := r || jsonb_build_object('qbo_by_name_tasks_still', v);
  reset role;

  -- Imported history can't be edited afterwards.
  set local role authenticated;
  begin
    update public.pulse_engagements set sold_amount = 1 where external_id = 'sub_1';
    r := r || jsonb_build_object('edit_imported_price', 'ALLOWED (bad)');
  exception when others then r := r || jsonb_build_object('edit_imported_price', sqlerrm); end;
  reset role;

  raise exception 'PULSE_TEST_RESULTS %', r::text;
end $$;
