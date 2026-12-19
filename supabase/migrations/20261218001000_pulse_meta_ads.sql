-- PULSE: Meta Ads results from Ads Manager exports.
--
-- Founders and marketing upload the CSV that Ads Manager exports (Campaigns, broken down by Day).
-- PULSE never talks to Meta: nothing here reads from or writes to an ad account, and nothing is
-- paused, changed or spent. The live connection (Tech → Integrations → Meta Ads) stays "Not connected".
--
-- Daily rows are the detail. They roll up into the weekly spend rows the campaign pages and reports
-- already use, marked source = 'meta_export', so every screen agrees. A week someone typed in by hand
-- is never overwritten: the file's days for that week are skipped and reported as a conflict.
-- Unknown stays null (e.g. leads when the export has no lead column), never zero.

-- ================================================================ tables

alter table public.pulse_campaign_spend drop constraint if exists pulse_campaign_spend_source_check;
alter table public.pulse_campaign_spend add constraint pulse_campaign_spend_source_check check (source in ('manual','meta_export'));

create table if not exists public.pulse_ad_imports (
  id uuid primary key default gen_random_uuid(),
  platform text not null default 'meta' check (platform = 'meta'),
  file_name text not null check (length(btrim(file_name)) between 1 and 255),
  file_sha256 text check (file_sha256 ~ '^[0-9a-f]{64}$'),
  currency text not null check (currency in ('USD','CAD')),
  date_from date not null,
  date_to date not null,
  rows_in_file int not null check (rows_in_file >= 0),
  summary jsonb not null default '{}'::jsonb,
  imported_by uuid references public.pulse_people(id),
  created_at timestamptz not null default now(),
  check (date_to >= date_from)
);

create table if not exists public.pulse_ad_daily (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.pulse_campaigns(id) on delete cascade,
  day date not null,
  spend numeric(12,2) not null check (spend >= 0),
  currency text not null check (currency in ('USD','CAD')),
  impressions bigint check (impressions is null or impressions >= 0),
  clicks bigint check (clicks is null or clicks >= 0),        -- link clicks
  leads int check (leads is null or leads >= 0),              -- null = the export didn't say
  import_id uuid references public.pulse_ad_imports(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, day)
);
create index if not exists pulse_ad_daily_day_idx on public.pulse_ad_daily(day);

alter table public.pulse_campaign_spend add column if not exists import_id uuid references public.pulse_ad_imports(id) on delete set null;

-- One PULSE campaign per Meta campaign ID.
create unique index if not exists pulse_campaigns_meta_ref_idx on public.pulse_campaigns(external_ref)
  where platform = 'meta' and external_ref is not null;

drop trigger if exists pulse_ad_daily_touch on public.pulse_ad_daily;
create trigger pulse_ad_daily_touch before update on public.pulse_ad_daily for each row execute function pulse_private.touch_updated_at();

-- ================================================================ access

alter table public.pulse_ad_imports enable row level security;
alter table public.pulse_ad_imports force row level security;
alter table public.pulse_ad_daily enable row level security;
alter table public.pulse_ad_daily force row level security;

-- Read: founders and marketing only (the same people who see spend). Writes only through the import below.
revoke all on public.pulse_ad_imports, public.pulse_ad_daily from anon, authenticated;
grant select on public.pulse_ad_imports, public.pulse_ad_daily to authenticated;
drop policy if exists ad_money on public.pulse_ad_imports;
create policy ad_money on public.pulse_ad_imports for select to authenticated using (pulse_private.sees_ad_money());
drop policy if exists ad_money on public.pulse_ad_daily;
create policy ad_money on public.pulse_ad_daily for select to authenticated using (pulse_private.sees_ad_money());

-- Weeks that came from a Meta file can't be typed over or removed by hand; upload a newer file instead.
drop policy if exists manual_rows_insert on public.pulse_campaign_spend;
create policy manual_rows_insert on public.pulse_campaign_spend as restrictive for insert to authenticated
  with check (source = 'manual');
drop policy if exists manual_rows_update on public.pulse_campaign_spend;
create policy manual_rows_update on public.pulse_campaign_spend as restrictive for update to authenticated
  using (source = 'manual') with check (source = 'manual');
drop policy if exists manual_rows_delete on public.pulse_campaign_spend;
create policy manual_rows_delete on public.pulse_campaign_spend as restrictive for delete to authenticated
  using (source = 'manual');

-- ================================================================ import

create or replace function pulse_private.week_monday(d date) returns date
language sql immutable set search_path = '' as $$ select d - (extract(isodow from d)::int - 1) $$;

-- p_file: { file_name, sha256, currency, rows: [{ key, meta_id, name, day, spend, impressions, clicks, leads }],
--           campaigns: { <key>: { action: 'create'|'link'|'skip', campaign_id?, business_id?, pipeline? } } }
-- Rows arrive already totalled per campaign and day (the browser adds up ad-set or ad-level rows).
-- With p_apply = false nothing is kept: the same work runs and is rolled back, so the preview is exactly
-- what the import would do.
create or replace function public.pulse_import_meta_ads(p_file jsonb, p_apply boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_cur text := p_file ->> 'currency';
  v_name text := btrim(coalesce(p_file ->> 'file_name', ''));
  v_sha text := lower(nullif(p_file ->> 'sha256', ''));
  v_map jsonb := coalesce(p_file -> 'campaigns', '{}'::jsonb);
  v_today date := pulse_private.local_date(now());
  v_import uuid;
  v_report jsonb;
  v_campaigns jsonb := '[]'::jsonb;
  v_conflicts jsonb := '[]'::jsonb;
  v_errors jsonb := '[]'::jsonb;
  v_prev jsonb;
  k record; r record; m jsonb;
  v_target uuid; v_tname text; v_tcur text; v_tplat text; v_tref text;
  v_status text; v_msg text; v_action text; v_bus text; v_pipe text;
  n_new int := 0; n_rev int := 0; n_same int := 0; n_skip int := 0; n_weeks int := 0; n_created int := 0;
  v_from date; v_to date; v_rows int;
begin
  if v_me is null or not pulse_private.sees_ad_money() then
    raise exception 'Only founders and marketing import ad results' using errcode = '42501';
  end if;
  if v_cur is null or v_cur not in ('USD','CAD') then
    raise exception 'Pick the currency the ad account reports in (USD or CAD)' using errcode = '22023';
  end if;
  if length(v_name) not between 1 and 255 then raise exception 'File name missing' using errcode = '22023'; end if;
  if v_sha is not null and v_sha !~ '^[0-9a-f]{64}$' then raise exception 'Bad file fingerprint' using errcode = '22023'; end if;
  if jsonb_typeof(p_file -> 'rows') <> 'array' or jsonb_array_length(p_file -> 'rows') = 0 then
    raise exception 'The file has no campaign rows' using errcode = '22023';
  end if;
  v_rows := jsonb_array_length(p_file -> 'rows');
  if v_rows > 20000 then raise exception 'Up to 20,000 campaign-days per upload. Export a shorter date range.' using errcode = '22023'; end if;
  if jsonb_typeof(v_map) <> 'object' then raise exception 'Bad campaign choices' using errcode = '22023'; end if;

  if v_sha is not null then
    select jsonb_build_object('at', i.created_at, 'by', p.name) into v_prev
      from public.pulse_ad_imports i left join public.pulse_people p on p.id = i.imported_by
     where i.file_sha256 = v_sha order by i.created_at desc limit 1;
  end if;

  begin
    drop table if exists pg_temp.meta_rows;
    create temp table pg_temp.meta_rows (
      ord int, key text, meta_id text, name text, day date, spend numeric(12,2),
      impressions bigint, clicks bigint, leads int, campaign_id uuid, skip_reason text
    ) on commit drop;

    -- Read and check each row; bad rows are listed, never guessed at.
    insert into pg_temp.meta_rows(ord, key, meta_id, name, day, spend, impressions, clicks, leads, skip_reason)
    select x.ord::int,
           left(btrim(x.j ->> 'key'), 300),
           nullif(btrim(x.j ->> 'meta_id'), ''),
           left(btrim(x.j ->> 'name'), 200),
           case when (x.j ->> 'day') ~ '^\d{4}-\d{2}-\d{2}$' then (x.j ->> 'day')::date end,
           case when (x.j ->> 'spend') ~ '^\d{1,10}(\.\d{1,2})?$' then (x.j ->> 'spend')::numeric end,
           case when (x.j ->> 'impressions') ~ '^\d{1,15}$' then (x.j ->> 'impressions')::bigint end,
           case when (x.j ->> 'clicks') ~ '^\d{1,15}$' then (x.j ->> 'clicks')::bigint end,
           case when (x.j ->> 'leads') ~ '^\d{1,9}$' then (x.j ->> 'leads')::int end,
           case
             when coalesce(btrim(x.j ->> 'key'), '') = '' or coalesce(btrim(x.j ->> 'name'), '') = '' then 'No campaign name'
             when coalesce(x.j ->> 'day', '') !~ '^\d{4}-\d{2}-\d{2}$' then 'No day (export with a breakdown by Day)'
             when coalesce(x.j ->> 'spend', '') !~ '^\d{1,10}(\.\d{1,2})?$' then 'Amount spent is not a number'
             when x.j ? 'impressions' and x.j -> 'impressions' <> 'null'::jsonb and (x.j ->> 'impressions') !~ '^\d{1,15}$' then 'Impressions is not a whole number'
             when x.j ? 'clicks' and x.j -> 'clicks' <> 'null'::jsonb and (x.j ->> 'clicks') !~ '^\d{1,15}$' then 'Link clicks is not a whole number'
             when x.j ? 'leads' and x.j -> 'leads' <> 'null'::jsonb and (x.j ->> 'leads') !~ '^\d{1,9}$' then 'Leads is not a whole number'
           end
      from jsonb_array_elements(p_file -> 'rows') with ordinality as x(j, ord);

    update pg_temp.meta_rows set skip_reason = 'Day is in the future' where skip_reason is null and day > v_today;
    update pg_temp.meta_rows set skip_reason = 'Day is before 2015' where skip_reason is null and day < date '2015-01-01';
    update pg_temp.meta_rows t set skip_reason = 'The same campaign and day appear twice' where skip_reason is null and exists (
      select 1 from pg_temp.meta_rows o where o.key = t.key and o.day = t.day and o.ord < t.ord and o.skip_reason is null);

    select coalesce(jsonb_agg(jsonb_build_object('row', ord, 'campaign', name, 'day', day, 'reason', skip_reason) order by ord), '[]'::jsonb)
      into v_errors from (select * from pg_temp.meta_rows where skip_reason is not null order by ord limit 200) e;
    n_skip := (select count(*) from pg_temp.meta_rows where skip_reason is not null);
    select min(day), max(day) into v_from, v_to from pg_temp.meta_rows where skip_reason is null;
    if v_from is null then raise exception 'None of the rows could be read. Check the export has Campaign name, Day and Amount spent.' using errcode = '22023'; end if;

    if p_apply then
      insert into public.pulse_ad_imports(file_name, file_sha256, currency, date_from, date_to, rows_in_file, imported_by)
      values (v_name, v_sha, v_cur, v_from, v_to, v_rows, v_me) returning id into v_import;
    end if;

    -- Decide where each campaign in the file goes.
    for k in
      select key, max(meta_id) as meta_id, max(name) as name, count(*) as days, sum(spend) as spend,
             case when count(leads) = count(*) then sum(leads) end as leads
        from pg_temp.meta_rows where skip_reason is null group by key order by max(name)
    loop
      m := coalesce(v_map -> k.key, '{}'::jsonb);
      v_target := null; v_tname := null; v_tcur := null; v_tplat := null; v_tref := null; v_msg := null;
      -- Existing match: Meta campaign ID first, then the exact name of a Meta campaign.
      if k.meta_id is not null then
        select id, name, currency, platform, external_ref into v_target, v_tname, v_tcur, v_tplat, v_tref
          from public.pulse_campaigns where platform = 'meta' and external_ref = k.meta_id;
      end if;
      if v_target is null and (select count(*) from public.pulse_campaigns c where c.platform = 'meta' and lower(btrim(c.name)) = lower(k.name)
                                 and (k.meta_id is null or c.external_ref is null)) = 1 then
        select id, name, currency, platform, external_ref into v_target, v_tname, v_tcur, v_tplat, v_tref
          from public.pulse_campaigns c where c.platform = 'meta' and lower(btrim(c.name)) = lower(k.name) and (k.meta_id is null or c.external_ref is null);
      end if;

      v_action := coalesce(m ->> 'action', case when v_target is null then 'create' else 'matched' end);
      if v_action not in ('matched','link','create','skip') then
        v_action := 'conflict'; v_msg := 'Unknown choice';
      elsif v_action = 'skip' then
        v_msg := 'Left out by choice';
      elsif v_action = 'link' then
        if coalesce(m ->> 'campaign_id', '') !~ '^[0-9a-f-]{36}$' then
          v_action := 'conflict'; v_msg := 'Pick the PULSE campaign to add it to';
        else
          select id, name, currency, platform, external_ref into v_target, v_tname, v_tcur, v_tplat, v_tref
            from public.pulse_campaigns where id = (m ->> 'campaign_id')::uuid;
          if v_target is null then v_action := 'conflict'; v_msg := 'That PULSE campaign no longer exists';
          elsif v_tplat <> 'meta' then v_action := 'conflict'; v_msg := format('%s is not a Meta campaign in PULSE', v_tname);
          elsif k.meta_id is not null and v_tref is not null and v_tref <> k.meta_id then
            v_action := 'conflict'; v_msg := format('%s is already tied to a different Meta campaign ID', v_tname);
          end if;
        end if;
      elsif v_action = 'matched' and v_target is null then
        v_action := 'create';
      end if;

      if v_action in ('matched','link') and v_tcur <> v_cur then
        v_action := 'conflict'; v_msg := format('%s is kept in %s but the file is in %s; nothing converted', v_tname, v_tcur, v_cur);
      end if;

      if v_action = 'create' then
        v_pipe := coalesce(nullif(m ->> 'pipeline', ''),
          case when k.name ~* 'recruit' then 'recruiting'
               when k.name ~* '(seo|aeo|agency|website)' then 'agency'
               when k.name ~* 'partner' then 'partner'
               else 'acquisition' end);
        v_bus := coalesce(nullif(m ->> 'business_id', ''), case when v_pipe = 'agency' then 'AGENCY' else 'TLD' end);
        if v_pipe not in ('acquisition','recruiting','agency','partner','other') then
          v_action := 'conflict'; v_msg := 'Unknown funnel';
        elsif not exists (select 1 from public.pulse_businesses b where b.id = v_bus) then
          v_action := 'conflict'; v_msg := 'Unknown business';
        elsif k.meta_id is not null and exists (select 1 from public.pulse_campaigns c where c.platform = 'meta' and c.external_ref = k.meta_id) then
          v_action := 'conflict'; v_msg := 'A PULSE campaign already has this Meta campaign ID';
        else
          insert into public.pulse_campaigns(name, business_id, platform, pipeline, status, currency, start_date, owner_person_id, created_by, external_ref, notes)
          values (left(k.name, 200), v_bus, 'meta', v_pipe, 'draft', v_cur,
                  (select min(day) from pg_temp.meta_rows where key = k.key and skip_reason is null), v_me, v_me, k.meta_id,
                  format('Added from a Meta Ads Manager export (%s) on %s. Spending in Meta; set its budget and status here. PULSE changes nothing in Meta.', v_name, v_today))
          returning id, name into v_target, v_tname;
          n_created := n_created + 1;
        end if;
      elsif v_action in ('matched','link') and k.meta_id is not null and v_tref is null then
        update public.pulse_campaigns set external_ref = k.meta_id where id = v_target;
      end if;

      if v_action in ('skip','conflict') then
        update pg_temp.meta_rows set skip_reason = coalesce(v_msg, 'Skipped') where key = k.key and skip_reason is null;
      else
        update pg_temp.meta_rows set campaign_id = v_target where key = k.key and skip_reason is null;
      end if;

      v_campaigns := v_campaigns || jsonb_build_object(
        'key', k.key, 'name', k.name, 'meta_id', k.meta_id, 'days', k.days, 'spend', k.spend, 'leads', k.leads,
        'action', v_action, 'campaign_id', case when v_action in ('matched','link') then v_target end,
        'campaign_name', v_tname, 'business_id', case when v_action = 'create' then v_bus end,
        'pipeline', case when v_action = 'create' then v_pipe end, 'message', v_msg);
    end loop;

    -- A week typed in by hand wins: its days in the file are skipped.
    with hit as (
      select distinct t.campaign_id, pulse_private.week_monday(t.day) as wk
        from pg_temp.meta_rows t join public.pulse_campaign_spend s
          on s.campaign_id = t.campaign_id and s.week_start = pulse_private.week_monday(t.day) and s.source = 'manual'
       where t.skip_reason is null and t.campaign_id is not null)
    select coalesce(jsonb_agg(jsonb_build_object('campaign', c.name, 'week', h.wk,
             'reason', 'Spend for this week was typed in by hand, so it was kept. Remove that week on the campaign page to use the file instead.') order by c.name, h.wk), '[]'::jsonb)
      into v_conflicts from hit h join public.pulse_campaigns c on c.id = h.campaign_id;
    update pg_temp.meta_rows t set skip_reason = 'Week typed in by hand'
     where t.skip_reason is null and exists (select 1 from public.pulse_campaign_spend s
       where s.campaign_id = t.campaign_id and s.week_start = pulse_private.week_monday(t.day) and s.source = 'manual');

    -- Count what changes, then write the days.
    select count(*) filter (where d.id is null),
           count(*) filter (where d.id is not null and (d.spend, d.impressions, d.clicks, d.leads) is distinct from (t.spend, t.impressions, t.clicks, t.leads)),
           count(*) filter (where d.id is not null and (d.spend, d.impressions, d.clicks, d.leads) is not distinct from (t.spend, t.impressions, t.clicks, t.leads))
      into n_new, n_rev, n_same
      from pg_temp.meta_rows t left join public.pulse_ad_daily d on d.campaign_id = t.campaign_id and d.day = t.day
     where t.skip_reason is null and t.campaign_id is not null;
    n_skip := (select count(*) from pg_temp.meta_rows where skip_reason is not null);

    insert into public.pulse_ad_daily(campaign_id, day, spend, currency, impressions, clicks, leads, import_id)
    select campaign_id, day, spend, v_cur, impressions, clicks, leads, v_import
      from pg_temp.meta_rows where skip_reason is null and campaign_id is not null
    on conflict (campaign_id, day) do update
      set spend = excluded.spend, impressions = excluded.impressions, clicks = excluded.clicks, leads = excluded.leads,
          import_id = coalesce(excluded.import_id, pulse_ad_daily.import_id)
      where (pulse_ad_daily.spend, pulse_ad_daily.impressions, pulse_ad_daily.clicks, pulse_ad_daily.leads)
            is distinct from (excluded.spend, excluded.impressions, excluded.clicks, excluded.leads);

    -- Roll each touched week up into the weekly spend everything else reads. Leads stay unknown for a
    -- week if any of its days didn't say.
    with wk as (
      select distinct campaign_id, pulse_private.week_monday(day) as week_start
        from pg_temp.meta_rows where skip_reason is null and campaign_id is not null),
    agg as (
      select w.campaign_id, w.week_start, sum(d.spend) as spend,
             case when count(d.leads) = count(*) then sum(d.leads) end as leads
        from wk w join public.pulse_ad_daily d on d.campaign_id = w.campaign_id and d.day between w.week_start and w.week_start + 6
       group by w.campaign_id, w.week_start),
    up as (
      insert into public.pulse_campaign_spend(campaign_id, week_start, spend, currency, leads, note, source, entered_by, import_id)
      select a.campaign_id, a.week_start, a.spend, v_cur, a.leads, 'From a Meta Ads Manager export', 'meta_export', v_me, v_import
        from agg a
      on conflict (campaign_id, week_start) do update
        set spend = excluded.spend, leads = excluded.leads, entered_by = excluded.entered_by,
            import_id = coalesce(excluded.import_id, pulse_campaign_spend.import_id)
        where pulse_campaign_spend.source = 'meta_export'
          and (pulse_campaign_spend.spend, pulse_campaign_spend.leads) is distinct from (excluded.spend, excluded.leads)
      returning 1)
    select count(*) into n_weeks from up;

    v_report := jsonb_build_object(
      'mode', case when p_apply then 'apply' else 'preview' end,
      'import_id', v_import,
      'file_name', v_name, 'currency', v_cur, 'date_from', v_from, 'date_to', v_to,
      'rows_in_file', v_rows,
      'days', jsonb_build_object('new', n_new, 'revised', n_rev, 'unchanged', n_same, 'skipped', n_skip),
      'weeks_updated', n_weeks,
      'campaigns_created', n_created,
      'spend_included', (select coalesce(sum(spend), 0) from pg_temp.meta_rows where skip_reason is null and campaign_id is not null),
      'campaigns', v_campaigns,
      'conflicts', v_conflicts,
      'errors', v_errors,
      'same_file_imported', v_prev);

    if p_apply then
      update public.pulse_ad_imports set summary = (v_report - 'campaigns'::text) || jsonb_build_object('campaigns', jsonb_array_length(v_campaigns))
       where id = v_import;
    else
      raise exception 'preview' using errcode = 'P0D02';
    end if;
  exception when sqlstate 'P0D02' then
    null;  -- preview: everything above is rolled back; the report is kept
  end;
  return v_report;
end $$;

revoke execute on function public.pulse_import_meta_ads(jsonb, boolean) from public, anon;
grant execute on function public.pulse_import_meta_ads(jsonb, boolean) to authenticated;

-- ================================================================ summary for the Meta Ads page

-- Totals for a date range, added up here so long months aren't cut off by row limits. Customers won are
-- counts only (deals credited to a campaign and won in the range), never deal details.
create or replace function public.pulse_meta_ads_summary(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not pulse_private.sees_ad_money() then
    raise exception 'Ad results are for founders and marketing' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Pick a range of up to 400 days' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'first_day', (select min(day) from public.pulse_ad_daily),
    'last_day', (select max(day) from public.pulse_ad_daily),
    'by_campaign', coalesce((select jsonb_agg(to_jsonb(x) order by x.spend desc) from (
        select d.campaign_id, d.currency, count(*) as days, sum(d.spend) as spend,
               case when count(d.impressions) = count(*) then sum(d.impressions) end as impressions,
               case when count(d.clicks) = count(*) then sum(d.clicks) end as clicks,
               case when count(d.leads) = count(*) then sum(d.leads) end as leads
          from public.pulse_ad_daily d where d.day between p_from and p_to
         group by d.campaign_id, d.currency) x), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(to_jsonb(y) order by y.day, y.currency) from (
        select d.day, d.currency, sum(d.spend) as spend from public.pulse_ad_daily d
         where d.day between p_from and p_to group by d.day, d.currency) y), '[]'::jsonb),
    'won', coalesce((select jsonb_object_agg(z.campaign_id, z.won) from (
        select o.campaign_id, count(*) as won from public.pulse_opportunities o
          join public.pulse_campaigns c on c.id = o.campaign_id and c.platform = 'meta'
         where o.stage = 'won' and pulse_private.local_date(o.closed_at) between p_from and p_to
         group by o.campaign_id) z), '{}'::jsonb));
end $$;

revoke execute on function public.pulse_meta_ads_summary(date, date) from public, anon;
grant execute on function public.pulse_meta_ads_summary(date, date) to authenticated;
