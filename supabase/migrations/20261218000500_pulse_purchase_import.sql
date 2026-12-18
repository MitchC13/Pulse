-- PULSE: import past purchases and payments (Stripe / QuickBooks / spreadsheet exports).
-- Founder-only (two-factor). Importing counts as the founder confirming the payments.
-- Idempotent: purchases and payments carry the id they had in the file's system, so re-running skips them.
-- Customers still being set up get the onboarding checklist, scheduled from the import date.

-- ================================================================ columns

alter table public.pulse_engagements add column if not exists external_source text;
alter table public.pulse_engagements add column if not exists external_id text;
create unique index if not exists pulse_engagements_external_uq
  on public.pulse_engagements(external_source, external_id) where external_id is not null;

alter table public.pulse_collections add column if not exists external_source text;
alter table public.pulse_collections add column if not exists external_id text;
create unique index if not exists pulse_collections_external_uq
  on public.pulse_collections(external_source, external_id) where external_id is not null;
create index if not exists pulse_collections_match_idx on public.pulse_collections(account_id, received_on, amount);

-- The recorded origin of a sale or payment can't be changed afterwards.
create or replace function pulse_private.engagement_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sold_amount is distinct from old.sold_amount or new.currency is distinct from old.currency
     or new.billing is distinct from old.billing or new.offer_id is distinct from old.offer_id
     or new.offer_version_id is distinct from old.offer_version_id or new.account_id is distinct from old.account_id
     or new.opportunity_id is distinct from old.opportunity_id or new.catalog_price_at_sale is distinct from old.catalog_price_at_sale
     or new.external_source is distinct from old.external_source or new.external_id is distinct from old.external_id then
    raise exception 'The sold price and terms are on record and can''t be edited' using errcode = 'P0001';
  end if;
  if auth.uid() is not null and new.success_person_id is distinct from old.success_person_id and not pulse_private.is_founder() then
    raise exception 'Only founders can reassign an engagement' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ================================================================ onboarding checklist (shared by wins and imports)

create or replace function pulse_private.start_onboarding(p_eng uuid, p_base date, p_deal_owner uuid, p_source text)
returns int language plpgsql security definer set search_path = '' as $$
declare
  e record;
  v_offer record;
  v_account record;
  v_tpl jsonb;
  s jsonb;
  v_owner uuid;
  v_success uuid;
  v_task uuid;
  v_prev uuid;
  v_me uuid := pulse_private.current_person_id();
  n int := 0;
  r record;
begin
  select * into e from public.pulse_engagements where id = p_eng;
  select * into v_offer from public.pulse_offers where id = e.offer_id;
  select * into v_account from public.pulse_accounts where id = e.account_id;
  v_success := coalesce(e.success_person_id, v_account.success_person_id,
    (select p.id from public.pulse_people p where p.role = 'member_success' and p.status <> 'revoked' order by p.name limit 1));
  select steps into v_tpl from public.pulse_delivery_templates where offer_id = e.offer_id;
  if v_tpl is null then select steps into v_tpl from public.pulse_delivery_templates where offer_id = '_generic'; end if;
  for s in select * from jsonb_array_elements(coalesce(v_tpl, '[]'::jsonb)) loop
    n := n + 1;
    v_owner := case s ->> 'owner'
      when 'deal_owner' then p_deal_owner
      when 'success' then v_success
      when 'offer_owner' then v_offer.owner_person_id
      when 'finance' then coalesce(
        (select p.id from public.pulse_people p where p.role = 'founder' and p.status <> 'revoked' and p.title ilike '%COO%' limit 1),
        (select p.id from public.pulse_people p where p.role = 'founder' and p.status <> 'revoked' order by p.name limit 1))
      else (select p.id from public.pulse_people p where p.role::text = s ->> 'owner' and p.status <> 'revoked' order by p.name limit 1)
    end;
    insert into public.pulse_tasks(key, title, description, business_id, offer_id, owner_person_id, due_date, required,
      source, created_by, account_id, engagement_id, step_kind)
    values ('ON-' || lpad(nextval('pulse_private.onboarding_key_seq')::text, 3, '0'),
      (s ->> 'title') || ' · ' || v_account.name, s ->> 'description', v_offer.business_id, e.offer_id,
      coalesce(v_owner, p_deal_owner, v_me),
      p_base + coalesce((s ->> 'offset_days')::int, 0), coalesce((s ->> 'required')::boolean, true),
      p_source, v_me, e.account_id, e.id, s ->> 'kind')
    returning id into v_task;
    if v_prev is not null then
      insert into public.pulse_task_dependencies(task_id, depends_on_id, kind) values (v_task, v_prev, 'hard');
    end if;
    v_prev := v_task;
  end loop;

  -- One heads-up per person with new onboarding work.
  for r in select distinct t.owner_person_id as pid from public.pulse_tasks t where t.engagement_id = e.id and t.owner_person_id is not null loop
    perform pulse_private.notify(r.pid, 'onboarding_started', 'New onboarding: ' || v_account.name,
      'You have steps in the ' || v_offer.name || ' onboarding checklist.', '/customers/' || e.account_id || '?tab=delivery',
      'engagement', e.id::text, 'onboarding:' || e.id || ':' || r.pid);
  end loop;
  return n;
end $$;

-- Same behaviour as before; the checklist now comes from start_onboarding.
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
  select v.id, v.price_usd, v.approval_status into v_ver_id, v_ver_price, v_ver_status from public.pulse_offer_versions v
   where v.offer_id = o.offer_id and v.approval_status = 'approved' and v.effective_date <= p_start_date
   order by v.effective_date desc, v.version desc limit 1;
  if v_ver_id is null then
    select v.id, v.price_usd, v.approval_status into v_ver_id, v_ver_price, v_ver_status
      from public.pulse_offer_versions v where v.offer_id = o.offer_id order by v.version desc limit 1;
  end if;

  perform set_config('pulse.win_exec', 'on', true);
  update public.pulse_opportunities set stage = 'won', quoted_amount = coalesce(quoted_amount, p_amount) where id = o.id;
  update public.pulse_accounts
     set status = case when status = 'prospect' then 'customer' else status end,
         success_person_id = coalesce(success_person_id,
           (select p.id from public.pulse_people p where p.role = 'member_success' and p.status <> 'revoked' order by p.name limit 1))
   where id = o.account_id;
  perform set_config('pulse.win_exec', '', true);
  select * into v_account from public.pulse_accounts where id = o.account_id;

  insert into public.pulse_engagements(account_id, opportunity_id, offer_id, offer_version_id, sold_amount, currency, billing,
    catalog_price_at_sale, catalog_status_at_sale, start_date, success_person_id, created_by)
  values (o.account_id, o.id, o.offer_id, v_ver_id, round(p_amount, 2), o.currency, v_offer.billing,
    v_ver_price, v_ver_status, p_start_date, v_account.success_person_id, v_me)
  returning id into v_eng;

  perform pulse_private.start_onboarding(v_eng, p_start_date, o.owner_person_id, 'Onboarding · ' || o.key);
  return v_eng;
end $$;

-- ================================================================ import

-- p_purchases: [{ key, customer: {name, email, phone, organization, external_id}, offer_id, start_date,
--                 sold_amount, currency, status, note, payments: [{ key, amount, currency, received_on, method, reference, note }] }]
-- Each purchase is all-or-nothing; one bad purchase doesn't stop the rest.
create or replace function public.pulse_import_purchases(p_purchases jsonb, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_src text := lower(btrim(coalesce(p_source, '')));
  p jsonb; pay jsonb; c jsonb;
  n int := 0;
  v_account uuid; v_eng uuid; v_existing record; v_offer record;
  v_email text; v_name text; v_org text; v_cext text; v_key text; v_pkey text;
  v_status text; v_start date; v_amount numeric; v_cur text; v_paid_on date; v_pcur text;
  v_ver_id uuid; v_ver_price numeric; v_ver_status text; v_success uuid;
  v_new_customer boolean; v_new_eng boolean; v_dup record; v_any_paid boolean;
  o_customers_created int := 0; o_customers_matched int := 0;
  o_purchases_created int := 0; o_purchases_existing int := 0;
  o_payments_created int := 0; o_payments_existing int := 0; o_payments_possible_dup int := 0;
  o_onboarding int := 0;
  o_errors jsonb := '[]'::jsonb; o_dups jsonb := '[]'::jsonb;
  v_totals jsonb := '{}'::jsonb;
  -- Per-purchase tallies, added to the totals only when the purchase goes in.
  l_cc int; l_cm int; l_pc int; l_pe int; l_yc int; l_ye int; l_yd int; l_on int; l_dups jsonb; l_tot jsonb;
begin
  if not pulse_private.is_founder_mfa() then
    raise exception 'Only a founder with two-factor sign-in can import purchases and payments' using errcode = '42501';
  end if;
  if v_src !~ '^[a-z0-9_]{2,30}$' then raise exception 'Unknown source' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_purchases) <> 'array' or jsonb_array_length(p_purchases) > 1000 then
    raise exception 'Send up to 1,000 purchases at a time' using errcode = 'P0001';
  end if;

  for p in select * from jsonb_array_elements(p_purchases) loop
    n := n + 1;
    c := coalesce(p -> 'customer', '{}'::jsonb);
    v_name := nullif(btrim(coalesce(c ->> 'name', '')), '');
    v_email := nullif(lower(btrim(coalesce(c ->> 'email', ''))), '');
    v_org := nullif(btrim(coalesce(c ->> 'organization', '')), '');
    v_cext := nullif(btrim(coalesce(c ->> 'external_id', '')), '');
    v_key := nullif(btrim(coalesce(p ->> 'key', '')), '');
    l_cc := 0; l_cm := 0; l_pc := 0; l_pe := 0; l_yc := 0; l_ye := 0; l_yd := 0; l_on := 0; l_dups := '[]'::jsonb; l_tot := '{}'::jsonb;
    begin
      if v_key is null then raise exception 'Missing purchase id'; end if;
      if v_name is null and v_email is null and v_org is null then raise exception 'No customer name or email'; end if;
      if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then v_email := null; end if;
      select * into v_offer from public.pulse_offers where id = p ->> 'offer_id';
      if not found then raise exception 'Unknown offer %', p ->> 'offer_id'; end if;
      if v_offer.business_id = 'CONQUER' then raise exception 'Mortgage production isn''t imported here'; end if;
      v_start := (p ->> 'start_date')::date;
      if v_start is null or v_start > current_date or v_start < date '2000-01-01' then raise exception 'Bad purchase date'; end if;
      v_amount := round((p ->> 'sold_amount')::numeric, 2);
      if v_amount is null or v_amount < 0 then raise exception 'Bad price'; end if;
      v_cur := upper(coalesce(nullif(btrim(p ->> 'currency'), ''), 'USD'));
      if v_cur !~ '^[A-Z]{3}$' then raise exception 'Bad currency'; end if;
      v_status := coalesce(nullif(p ->> 'status', ''), 'completed');
      if v_status not in ('onboarding','active','paused','cancelled','completed') then raise exception 'Bad status'; end if;

      -- Customer: same email, else same id from this source, else a new customer.
      v_account := null; v_new_customer := false;
      if v_email is not null then
        select ct.account_id into v_account from public.pulse_contacts ct where lower(ct.email) = v_email limit 1;
      end if;
      if v_account is null and v_cext is not null then
        select a.id into v_account from public.pulse_accounts a where a.external_source = v_src and a.external_id = v_cext;
        if v_account is null then
          select ct.account_id into v_account from public.pulse_contacts ct where ct.external_source = v_src and ct.external_id = v_cext;
        end if;
      end if;
      if v_account is null and v_email is null then
        -- No email (QuickBooks often has none): the one customer whose main contact or name matches exactly.
        select min(x.id::text)::uuid into v_account from (
          select a.id from public.pulse_accounts a where lower(a.name) in (lower(v_name), lower(v_org))
          union select ct.account_id from public.pulse_contacts ct where lower(ct.full_name) = lower(v_name)
        ) x having count(distinct x.id) = 1;
      end if;
      if v_account is null then
        insert into public.pulse_accounts(name, kind, status, owner_person_id, external_source, external_id, created_by)
        values (coalesce(v_org, v_name, v_email), case when v_org is not null then 'team' else 'individual' end,
                'customer', v_me, v_src, coalesce(v_cext, v_email), v_me)
        returning id into v_account;
        insert into public.pulse_contacts(account_id, full_name, email, phone, is_primary, external_source, external_id, created_by)
        values (v_account, coalesce(v_name, v_org, v_email), v_email, nullif(btrim(coalesce(c ->> 'phone', '')), ''), true,
                v_src, coalesce(v_cext, v_email), v_me);
        v_new_customer := true;
        l_cc := 1;
      else
        update public.pulse_accounts set status = 'customer' where id = v_account and status = 'prospect';
        l_cm := 1;
      end if;

      -- Purchase.
      select * into v_existing from public.pulse_engagements where external_source = v_src and external_id = v_key;
      v_new_eng := not found;
      if v_new_eng then
        -- The same sale from another system (Stripe and QuickBooks both list it): same customer and offer, from another source,
        -- starting up to a week later or (payment plans and subscriptions) earlier: 90 days for one-time sales, any time for recurring.
        select * into v_existing from public.pulse_engagements e
         where e.account_id = v_account and e.offer_id = v_offer.id and e.external_source is distinct from v_src
           and e.start_date <= v_start + 7
           and (v_offer.billing not in ('one_time','production') or e.start_date >= v_start - 90)
         order by abs(e.start_date - v_start) limit 1;
        v_new_eng := not found;
      end if;
      if not v_new_eng then
        if v_existing.account_id <> v_account then raise exception 'This purchase id is already on another customer'; end if;
        v_eng := v_existing.id;
        l_pe := 1;
      else
        select v.id, v.price_usd, v.approval_status into v_ver_id, v_ver_price, v_ver_status from public.pulse_offer_versions v
         where v.offer_id = v_offer.id and v.approval_status = 'approved' and v.effective_date <= v_start
         order by v.effective_date desc, v.version desc limit 1;
        if v_ver_id is null then v_ver_price := null; v_ver_status := null; end if;
        v_success := null;
        if v_status in ('onboarding','active') then
          v_success := coalesce((select a.success_person_id from public.pulse_accounts a where a.id = v_account),
            (select pp.id from public.pulse_people pp where pp.role = 'member_success' and pp.status <> 'revoked' order by pp.name limit 1));
          update public.pulse_accounts set success_person_id = v_success where id = v_account and success_person_id is null;
        end if;
        insert into public.pulse_engagements(account_id, offer_id, offer_version_id, sold_amount, currency, billing,
          catalog_price_at_sale, catalog_status_at_sale, start_date, status, success_person_id, created_by,
          external_source, external_id)
        values (v_account, v_offer.id, v_ver_id, v_amount, v_cur, v_offer.billing, v_ver_price, v_ver_status, v_start,
          v_status, v_success, v_me, v_src, v_key)
        returning id into v_eng;
        l_pc := 1;
        if v_status = 'onboarding' then
          perform pulse_private.start_onboarding(v_eng, current_date,
            (select a.owner_person_id from public.pulse_accounts a where a.id = v_account), 'Onboarding · imported');
          l_on := 1;
        end if;
      end if;

      -- Payments: confirmed by the importing founder.
      for pay in select * from jsonb_array_elements(coalesce(p -> 'payments', '[]'::jsonb)) loop
        v_pkey := nullif(btrim(coalesce(pay ->> 'key', '')), '');
        v_amount := round((pay ->> 'amount')::numeric, 2);
        v_paid_on := (pay ->> 'received_on')::date;
        v_pcur := upper(coalesce(nullif(btrim(pay ->> 'currency'), ''), v_cur));
        if v_pkey is null or v_amount is null or v_amount <= 0 or v_paid_on is null or v_paid_on > current_date
           or v_pcur !~ '^[A-Z]{3}$' then
          raise exception 'Bad payment on %', coalesce(pay ->> 'received_on', 'unknown date');
        end if;
        if exists (select 1 from public.pulse_collections cl where cl.external_source = v_src and cl.external_id = v_pkey) then
          l_ye := l_ye + 1; continue;
        end if;
        -- Same customer, day, amount and currency already recorded some other way (e.g. Stripe and QuickBooks both list it).
        select cl.id, coalesce(cl.external_source, 'entered in PULSE') as src into v_dup from public.pulse_collections cl
         where cl.account_id = v_account and cl.received_on = v_paid_on and cl.amount = v_amount and cl.currency = v_pcur
           and cl.status <> 'rejected' and cl.external_source is distinct from v_src limit 1;
        if found then
          l_yd := l_yd + 1;
          if jsonb_array_length(o_dups) + jsonb_array_length(l_dups) < 100 then
            l_dups := l_dups || jsonb_build_object('customer', coalesce(v_name, v_org, v_email), 'date', v_paid_on,
              'amount', v_amount, 'currency', v_pcur, 'already_from', v_dup.src);
          end if;
          continue;
        end if;
        perform set_config('pulse.collection_exec', 'on', true);
        insert into public.pulse_collections(account_id, engagement_id, amount, currency, received_on, method, reference, note,
          status, decided_by, decided_at, decision_note, external_source, external_id)
        values (v_account, v_eng, v_amount, v_pcur, v_paid_on,
          case when pay ->> 'method' in ('card','bank_transfer','etransfer','cheque','cash','other') then pay ->> 'method' end,
          left(nullif(btrim(coalesce(pay ->> 'reference', '')), ''), 200), left(nullif(btrim(coalesce(pay ->> 'note', '')), ''), 500),
          'confirmed', v_me, now(), 'Confirmed by founder at import (' || v_src || ')', v_src, v_pkey);
        perform set_config('pulse.collection_exec', '', true);
        l_yc := l_yc + 1;
        l_tot := jsonb_set(l_tot, array[v_pcur], to_jsonb(coalesce((l_tot ->> v_pcur)::numeric, 0) + v_amount));
      end loop;

      select exists (select 1 from public.pulse_collections cl where cl.engagement_id = v_eng and cl.status = 'confirmed') into v_any_paid;
      if v_any_paid then
        update public.pulse_tasks set state = 'done', evidence = 'Payment confirmed at import'
         where engagement_id = v_eng and step_kind = 'payment' and state not in ('done','cancelled');
      end if;

      o_customers_created := o_customers_created + l_cc; o_customers_matched := o_customers_matched + l_cm;
      o_purchases_created := o_purchases_created + l_pc; o_purchases_existing := o_purchases_existing + l_pe;
      o_payments_created := o_payments_created + l_yc; o_payments_existing := o_payments_existing + l_ye;
      o_payments_possible_dup := o_payments_possible_dup + l_yd; o_onboarding := o_onboarding + l_on;
      o_dups := o_dups || l_dups;
      select coalesce(jsonb_object_agg(k, coalesce((v_totals ->> k)::numeric, 0) + coalesce((l_tot ->> k)::numeric, 0)), '{}'::jsonb)
        into v_totals from (select jsonb_object_keys(v_totals) as k union select jsonb_object_keys(l_tot)) keys;
    exception when others then
      perform set_config('pulse.collection_exec', '', true);
      o_errors := o_errors || jsonb_build_object('purchase', n, 'customer', coalesce(v_name, v_org, v_email, '?'), 'error', sqlerrm);
    end;
  end loop;

  return jsonb_build_object(
    'customers_created', o_customers_created, 'customers_matched', o_customers_matched,
    'purchases_created', o_purchases_created, 'purchases_existing', o_purchases_existing,
    'payments_created', o_payments_created, 'payments_existing', o_payments_existing,
    'payments_possible_duplicate', o_payments_possible_dup, 'possible_duplicates', o_dups,
    'onboarding_started', o_onboarding, 'collected', v_totals, 'errors', o_errors);
end $$;

revoke execute on function public.pulse_import_purchases(jsonb, text) from public, anon;
grant execute on function public.pulse_import_purchases(jsonb, text) to authenticated;
revoke execute on all functions in schema pulse_private from public, anon;
grant execute on all functions in schema pulse_private to authenticated;

-- ================================================================ collected revenue (founders)

-- Confirmed payments by month, currency and offer. Aggregated here so long histories aren't cut off by row limits.
create or replace function public.pulse_collected_summary()
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if not pulse_private.is_founder_mfa() then
    raise exception 'Founders only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object('month', x.month, 'currency', x.currency, 'offer_id', x.offer_id, 'amount', x.amount, 'payments', x.payments))
      from (
        select to_char(c.received_on, 'YYYY-MM') as month, c.currency, e.offer_id, sum(c.amount) as amount, count(*) as payments
        from public.pulse_collections c left join public.pulse_engagements e on e.id = c.engagement_id
        where c.status = 'confirmed'
        group by 1, 2, 3
      ) x), '[]'::jsonb),
    'customers', (select count(distinct c.account_id) from public.pulse_collections c where c.status = 'confirmed'),
    'first', (select min(c.received_on) from public.pulse_collections c where c.status = 'confirmed'));
end $$;
revoke execute on function public.pulse_collected_summary() from public, anon;
grant execute on function public.pulse_collected_summary() to authenticated;
