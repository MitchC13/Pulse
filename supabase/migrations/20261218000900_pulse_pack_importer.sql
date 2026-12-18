-- Importer for the PULSE portable data pack (pulse-portable-2.0). Holds code only; the pack is passed in as JSON.
--   select pulse_private.import_pack(<core json>, <private json>, false);  -- preview: runs everything, then rolls it back
--   select pulse_private.import_pack(<core json>, <private json>, true);   -- apply
-- Matching is by stable ID (pack ID -> record via natural keys or pulse_import_keys), so a repeat run changes nothing.
-- Existing values are never overwritten: empty fields are filled, and differences are reported as conflicts (live kept).
-- Founder-only markers are the one exception: they are always enforced.
-- Nothing here creates logins, changes permissions, contacts anyone, or switches on automation.

-- Upsert one record. p_match: columns that identify it (empty = always insert). p_fill: compared and filled when empty.
-- p_force: always set. p_insert: used only when creating. Returns {outcome, row, conflicts}.
create or replace function pulse_private.imp_put(p_table text, p_match jsonb, p_fill jsonb,
  p_force jsonb default '{}'::jsonb, p_insert jsonb default '{}'::jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  v_where text; v_cur jsonb; v_new jsonb; v_cols text; v_set text; k text; v_n int := 0;
  v_upd jsonb := '{}'; v_conf jsonb := '[]'; v_all jsonb := coalesce(p_fill, '{}') || coalesce(p_force, '{}');
begin
  if p_match <> '{}'::jsonb then
    select string_agg(format('t.%I is not distinct from m.%I', key, key), ' and ') into v_where from jsonb_object_keys(p_match) key;
    execute format('select count(*), (array_agg(to_jsonb(t)))[1] from public.%I t, jsonb_populate_record(null::public.%I, $1) m where %s',
                   p_table, p_table, v_where) into v_n, v_cur using p_match;
    if v_n > 1 then raise exception 'Import match on % is ambiguous: %', p_table, p_match; end if;
  end if;
  if v_cur is null then
    select string_agg(format('%I', key), ', ') into v_cols from jsonb_object_keys(p_match || coalesce(p_insert, '{}') || v_all) key;
    execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) returning to_jsonb(%I.*)',
                   p_table, v_cols, v_cols, p_table, p_table) into v_cur using p_match || coalesce(p_insert, '{}') || v_all;
    return jsonb_build_object('outcome', 'inserted', 'row', v_cur, 'conflicts', '[]'::jsonb);
  end if;
  -- Normalise incoming values through the column types before comparing.
  execute format('select to_jsonb(r) from jsonb_populate_record(null::public.%I, $1) r', p_table) into v_new using v_all;
  for k in select jsonb_object_keys(v_all) loop
    if (v_new -> k) is not distinct from (v_cur -> k) then continue; end if;
    if coalesce(p_force, '{}') ? k or coalesce(v_cur -> k, 'null'::jsonb) = 'null'::jsonb then
      if coalesce(v_new -> k, 'null'::jsonb) <> 'null'::jsonb or coalesce(p_force, '{}') ? k then
        v_upd := v_upd || jsonb_build_object(k, v_new -> k);
      end if;
    elsif coalesce(v_new -> k, 'null'::jsonb) <> 'null'::jsonb then
      v_conf := v_conf || jsonb_build_array(jsonb_build_object('field', k, 'live', v_cur -> k, 'pack', v_new -> k));
    end if;
  end loop;
  if v_upd = '{}'::jsonb then
    return jsonb_build_object('outcome', 'unchanged', 'row', v_cur, 'conflicts', v_conf);
  end if;
  select string_agg(format('%I = r.%I', key, key), ', ') into v_set from jsonb_object_keys(v_upd) key;
  execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r, jsonb_populate_record(null::public.%I, $2) m where %s returning to_jsonb(t.*)',
                 p_table, v_set, p_table, p_table, v_where) into v_cur using v_upd, p_match;
  return jsonb_build_object('outcome', 'updated', 'row', v_cur, 'conflicts', v_conf, 'changed', (select jsonb_agg(key) from jsonb_object_keys(v_upd) key));
end $$;

create or replace function pulse_private.imp_entry(p_entity text, p_ext text, p_res jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_array(jsonb_build_object('e', p_entity, 'x', p_ext, 'o', p_res ->> 'outcome',
    'c', coalesce(p_res -> 'conflicts', '[]'::jsonb), 'ch', p_res -> 'changed'))
$$;

create or replace function pulse_private.imp_key(p_source text, p_ext text, p_entity text, p_id text, p_restricted boolean default false)
returns void language sql set search_path = '' as $$
  insert into public.pulse_import_keys(source, external_id, entity, entity_id, restricted)
  values (p_source, p_ext, p_entity, p_id, p_restricted)
  on conflict (source, external_id) do update set entity = excluded.entity, entity_id = excluded.entity_id, restricted = excluded.restricted
    where (pulse_import_keys.entity, pulse_import_keys.entity_id, pulse_import_keys.restricted)
          is distinct from (excluded.entity, excluded.entity_id, excluded.restricted)
$$;

-- Pack pipeline stage -> where that stage lives in the app today.
create or replace function pulse_private.imp_stage(p_type text, p_name text)
returns text language sql immutable set search_path = '' as $$
  select case p_type
    when 'deal' then case
      when p_name ~* '^(registered|need identified|consent)' then 'new'
      when p_name ~* '^(attended|applied)' then 'workshop'
      when p_name ~* 'booked' then 'booked'
      when p_name ~* '(held|delivered|qualified|proposal)' then 'held'
      when p_name ~* '^won' then 'won'
      when p_name ~* '^lost' then 'lost'
      else null end
    when 'partner' then case
      when p_name ~* '^(identified|idea)' then 'prospect'
      when p_name ~* '^(discovery|fit|fact)' then 'discovery'
      when p_name ~* '^(terms|approval pending|counsel)' then 'negotiating'
      when p_name ~* '^(signed|pilot|review)' then 'pilot'
      when p_name ~* '^(renew|approved for)' then 'active'
      when p_name ~* '^(blocked)' then 'paused'
      when p_name ~* '^(declined)' then 'ended'
      else null end
    else null end
$$;

create or replace function pulse_private.import_pack_run(p_core jsonb, p_priv jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  c jsonb := p_core;
  pv jsonb := coalesce(p_priv, '{}'::jsonb);
  src text := coalesce(p_core ->> 'schema_version', 'pulse-portable');
  v_log jsonb := '[]';
  v_issues jsonb := '[]';
  v_pp jsonb;
  v_res jsonb;
  x jsonb; y jsonb; s jsonb;
  v_id text; v_uuid uuid; v_uuid2 uuid;
  v_txt text; v_n int; i int;
  v_tasks jsonb; v_private_ids text[];
  v_proj_map jsonb := '{"PRJ-002":"P-MEM","PRJ-003":"P-REC","PRJ-004":"P-PART","PRJ-005":"P-SEO","PRJ-006":"P-EVT","PRJ-009":"P-SDR"}';
  v_ms_map jsonb := '{"MS-001":"M1","MS-002":"M2","MS-005":"M4","MS-011":"M6"}';
  v_cad_map jsonb := '{"CAD-001":"Daily content","CAD-009":"Weekly scorecard"}';
  v_kpi_map jsonb := '{"KPI-001":"acquisition_installs","KPI-002":"recruiting_installs","KPI-003":"active_acquisition_coaching",
    "KPI-004":"active_recruiting_coaching","KPI-005":"active_seo_accounts","KPI-006":"held_call_close_rate","KPI-007":"published_content",
    "KPI-008":"acquisition_workshops","KPI-009":"recruiting_workshops","KPI-010":"partner_pilots","KPI-011":"private_events",
    "KPI-012":"agency_direct_gross_margin","KPI-013":"paid_cac","KPI-014":"integration_stale_count"}';
  v_role_map jsonb := '{"founder_ceo":"founder","founder_coo":"founder","marketing":"marketing","technology":"technology","sales":"sales","member_success":"member_success"}';
  v_base public.pulse_scenarios;
  v_summary jsonb;
  v_checks jsonb := '{}';
begin
  if c ->> 'schema_version' is distinct from 'pulse-portable-2.0' then
    raise exception 'Expected a pulse-portable-2.0 core file, got %', c ->> 'schema_version';
  end if;
  if pv <> '{}'::jsonb and pv ->> 'data_classification' is distinct from 'founders_only' then
    raise exception 'The private file must be classified founders_only';
  end if;

  select jsonb_object_agg(name, id) into v_pp from public.pulse_people;
  v_tasks := coalesce(c -> 'tasks', '[]') || coalesce(pv -> 'private_tasks', '[]');
  select coalesce(array_agg(t ->> 'id'), '{}') into v_private_ids from jsonb_array_elements(coalesce(pv -> 'private_tasks', '[]')) t;

  -- -------------------------------------------------------------- businesses and reporting containers
  for x in select * from jsonb_array_elements(c -> 'businesses') loop
    v_res := pulse_private.imp_put('pulse_businesses', jsonb_build_object('id', x ->> 'id'),
      jsonb_build_object('name', x ->> 'name', 'kind', case when x ? 'kind' then 'reporting_container' else 'business' end),
      '{}', jsonb_build_object('short_name', case x ->> 'id' when 'BRAND' then 'Brand' else x ->> 'id' end,
        'color', case x ->> 'id' when 'BRAND' then '#9A6B1F' else '#5B6478' end,
        'role_summary', case x ->> 'id' when 'BRAND' then 'Founder personal brand: content and authority (reporting container, not a company)' else null end,
        'sort', 5));
    v_log := v_log || pulse_private.imp_entry('businesses', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, 'business:' || (x ->> 'id'), 'business', x ->> 'id');
  end loop;

  -- -------------------------------------------------------------- people (matched, never created) and future roles
  for x in select * from jsonb_array_elements(c -> 'team_directory') loop
    if x ->> 'role_template' = 'future_role' then
      v_res := pulse_private.imp_put('pulse_planned_roles', jsonb_build_object('key', x ->> 'id'),
        jsonb_build_object('display_name', x ->> 'display_name', 'title', x ->> 'title', 'business_id', x ->> 'primary_business_id',
          'accountability', x ->> 'accountability', 'status', x ->> 'status'));
      v_log := v_log || pulse_private.imp_entry('planned_roles', x ->> 'id', v_res);
      perform pulse_private.imp_key(src, x ->> 'id', 'planned_role', v_res -> 'row' ->> 'id');
    elsif v_pp ? (x ->> 'display_name') then
      v_res := pulse_private.imp_put('pulse_people', jsonb_build_object('name', x ->> 'display_name'),
        jsonb_build_object('title', x ->> 'title', 'accountability', x ->> 'accountability'));
      v_log := v_log || pulse_private.imp_entry('people', x ->> 'id', v_res);
      perform pulse_private.imp_key(src, x ->> 'id', 'person', v_res -> 'row' ->> 'id');
      if (v_res -> 'row' ->> 'role') is distinct from (v_role_map ->> (x ->> 'role_template')) then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind', 'role_mismatch', 'id', x ->> 'id',
          'detail', format('%s is %s in PULSE; pack role template is %s (not changed)', x ->> 'display_name', v_res -> 'row' ->> 'role', x ->> 'role_template')));
      end if;
    else
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind', 'person_not_found', 'id', x ->> 'id',
        'detail', format('%s is not in PULSE; no record or login was created', x ->> 'display_name')));
    end if;
  end loop;
  select jsonb_object_agg(name, id) into v_pp from public.pulse_people;

  -- -------------------------------------------------------------- offers and price versions (drafts only)
  i := 0;
  for x in select * from jsonb_array_elements(c -> 'offers') loop
    i := i + 1;
    v_res := pulse_private.imp_put('pulse_offers', jsonb_build_object('id', x ->> 'id'),
      jsonb_build_object('business_id', x ->> 'business_id', 'name', x ->> 'name', 'billing', x ->> 'billing',
        'lifecycle', x ->> 'status', 'icp', x ->> 'icp', 'positioning', x ->> 'positioning'),
      '{}', jsonb_build_object('sort', 100 + i,
        'deliverables', (select string_agg(d, '; ') from jsonb_array_elements_text(coalesce(x -> 'deliverables', '[]')) d)));
    v_log := v_log || pulse_private.imp_entry('offers', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'offer', x ->> 'id');
    v_res := pulse_private.imp_put('pulse_offer_versions', jsonb_build_object('offer_id', x ->> 'id', 'version', 1),
      jsonb_build_object('price_usd', x -> 'price_usd', 'billing', x ->> 'billing', 'effective_date', x ->> 'effective_date', 'currency', 'USD'),
      '{}', jsonb_build_object('approval_status', 'draft',
        'note', 'From the PULSE data pack (' || coalesce(x ->> 'price_status', x ->> 'status') || '). Not approved; founder approval required.'));
    v_log := v_log || pulse_private.imp_entry('offer_prices', x ->> 'id', v_res);
  end loop;

  -- -------------------------------------------------------------- ascension and upsell paths
  for x in select * from jsonb_array_elements(c -> 'ascension_rules') loop
    v_res := pulse_private.imp_put('pulse_offer_routes',
      jsonb_build_object('from_offer_id', x ->> 'from_offer_id', 'to_offer_id', x ->> 'to_offer_id'),
      jsonb_build_object('signal', x ->> 'signal', 'owner_person_id', v_pp ->> (x ->> 'owner'),
        'approval_check', x ->> 'approval_check', 'human_review', coalesce((x ->> 'human_review')::boolean, true)),
      '{}', jsonb_build_object('kind', case when x ->> 'to_offer_id' in ('TLD-COACH','TLD-RCOACH') then 'ascension' else 'upsell' end,
        'label', 'Next: ' || (select o.name from public.pulse_offers o where o.id = x ->> 'to_offer_id')));
    v_log := v_log || pulse_private.imp_entry('ascension_paths', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'offer_route', v_res -> 'row' ->> 'id');
  end loop;
  for x in select * from jsonb_array_elements(c -> 'offers') loop
    for v_txt in select * from jsonb_array_elements_text(coalesce(x -> 'eligible_upsell_offer_ids', '[]')) loop
      v_res := pulse_private.imp_put('pulse_offer_routes',
        jsonb_build_object('from_offer_id', x ->> 'id', 'to_offer_id', v_txt), '{}', '{}',
        jsonb_build_object('kind', 'upsell', 'label', 'Eligible upsell: ' || (select o.name from public.pulse_offers o where o.id = v_txt)));
      v_log := v_log || pulse_private.imp_entry('eligible_upsells', (x ->> 'id') || '->' || v_txt, v_res);
    end loop;
  end loop;

  -- -------------------------------------------------------------- projects
  for x in select * from jsonb_array_elements(c -> 'projects') loop
    v_res := pulse_private.imp_put('pulse_projects', jsonb_build_object('key', coalesce(v_proj_map ->> (x ->> 'id'), x ->> 'id')),
      jsonb_build_object('name', x ->> 'name', 'business_id', x ->> 'business_id', 'owner_person_id', v_pp ->> (x ->> 'owner'),
        'start_date', x ->> 'start_date', 'target_date', x ->> 'target_date'),
      '{}', jsonb_build_object('status', 'planned', 'sort', 100));
    v_log := v_log || pulse_private.imp_entry('projects', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'project', v_res -> 'row' ->> 'id');
  end loop;

  -- -------------------------------------------------------------- tasks (core + founder-only)
  for x in select * from jsonb_array_elements(v_tasks) loop
    if (x ->> 'owner') is not null and not v_pp ? (x ->> 'owner') then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind', 'owner_not_found', 'id', x ->> 'id', 'detail', x ->> 'owner'));
    end if;
    v_res := pulse_private.imp_put('pulse_tasks', jsonb_build_object('key', x ->> 'id'),
      jsonb_build_object('title', x ->> 'title', 'owner_person_id', v_pp ->> (x ->> 'owner'), 'due_date', x ->> 'due_date',
        'description', case when x ->> 'acceptance' is not null then 'Done when: ' || (x ->> 'acceptance') end),
      case when x ->> 'id' = any(v_private_ids) then jsonb_build_object('restricted', true) else '{}'::jsonb end,
      jsonb_build_object('state', 'planned', 'priority', coalesce(x ->> 'priority', 'normal'), 'required', true,
        'source', case when x ->> 'source' = 'Q1 roadmap' then 'Q1 roadmap' else 'PULSE pack: ' || (x ->> 'source') end));
    v_log := v_log || pulse_private.imp_entry(case when x ->> 'id' = any(v_private_ids) then 'founder_only_tasks' else 'tasks' end, x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'task', v_res -> 'row' ->> 'id', x ->> 'id' = any(v_private_ids));
  end loop;

  -- dependencies (added, never removed)
  for x in select * from jsonb_array_elements(v_tasks) loop
    select id into v_uuid from public.pulse_tasks where key = x ->> 'id';
    for v_txt in select * from jsonb_array_elements_text(coalesce(x -> 'depends_on', '[]')) loop
      select id into v_uuid2 from public.pulse_tasks where key = v_txt;
      if v_uuid2 is null then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind', 'dependency_not_found', 'id', x ->> 'id', 'detail', v_txt));
        continue;
      end if;
      insert into public.pulse_task_dependencies(task_id, depends_on_id, kind) values (v_uuid, v_uuid2, 'hard')
      on conflict do nothing;
      get diagnostics v_n = row_count;
      v_log := v_log || jsonb_build_array(jsonb_build_object('e', 'task_links', 'x', (x ->> 'id') || '<-' || v_txt,
        'o', case when v_n = 1 then 'inserted' else 'unchanged' end, 'c', '[]'::jsonb));
    end loop;
  end loop;

  -- project membership (a task can sit in several pack projects)
  for x in select * from jsonb_array_elements(c -> 'projects') loop
    select id into v_uuid from public.pulse_projects where key = coalesce(v_proj_map ->> (x ->> 'id'), x ->> 'id');
    for v_txt in select * from jsonb_array_elements_text(coalesce(x -> 'task_ids', '[]')) loop
      select id into v_uuid2 from public.pulse_tasks where key = v_txt;
      if v_uuid2 is null then
        v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind', 'project_task_not_found', 'id', x ->> 'id', 'detail', v_txt));
        continue;
      end if;
      insert into public.pulse_project_tasks(project_id, task_id) values (v_uuid, v_uuid2) on conflict do nothing;
      get diagnostics v_n = row_count;
      v_log := v_log || jsonb_build_array(jsonb_build_object('e', 'project_tasks', 'x', (x ->> 'id') || ':' || v_txt,
        'o', case when v_n = 1 then 'inserted' else 'unchanged' end, 'c', '[]'::jsonb));
    end loop;
  end loop;

  -- -------------------------------------------------------------- milestones
  for x in select * from jsonb_array_elements(c -> 'milestones') loop
    v_res := pulse_private.imp_put('pulse_milestones', jsonb_build_object('key', coalesce(v_ms_map ->> (x ->> 'id'), x ->> 'id')),
      jsonb_build_object('name', x ->> 'name', 'due_date', x ->> 'target_date', 'owner_person_id', v_pp ->> (x ->> 'owner'),
        'gate_task_id', (select id from public.pulse_tasks where key = x ->> 'task_id'), 'success_evidence', x ->> 'success_evidence'));
    v_log := v_log || pulse_private.imp_entry('milestones', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'milestone', v_res -> 'row' ->> 'id');
  end loop;

  -- -------------------------------------------------------------- goals, hiring, evidence
  for x in select * from jsonb_array_elements(c -> 'strategic_goals') loop
    v_res := pulse_private.imp_put('pulse_goals', jsonb_build_object('key', x ->> 'id'),
      jsonb_build_object('name', x ->> 'name', 'business_id', x ->> 'business_id', 'owner_person_id', v_pp ->> (x ->> 'owner'),
        'horizon', x ->> 'horizon', 'status', x ->> 'status', 'success_measure', x ->> 'success_measure', 'visibility', 'team'));
    v_log := v_log || pulse_private.imp_entry('goals', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'goal', v_res -> 'row' ->> 'id');
    for v_txt in select * from jsonb_array_elements_text(coalesce(x -> 'project_ids', '[]')) loop
      insert into public.pulse_goal_projects(goal_id, project_id)
      select (v_res -> 'row' ->> 'id')::uuid, p.id from public.pulse_projects p where p.key = coalesce(v_proj_map ->> v_txt, v_txt)
      on conflict do nothing;
    end loop;
  end loop;
  for x in select * from jsonb_array_elements(c -> 'hiring_plans') loop
    v_res := pulse_private.imp_put('pulse_hiring_plans', jsonb_build_object('key', x ->> 'id'),
      jsonb_build_object('role', x ->> 'role', 'business_id', x ->> 'business_id', 'owner_person_id', v_pp ->> (x ->> 'owner'),
        'status', x ->> 'status', 'criteria', coalesce(x -> 'criteria', '[]'),
        'decision_task_id', (select id from public.pulse_tasks where key = x ->> 'decision_task_id'),
        'onboarding_task_id', (select id from public.pulse_tasks where key = x ->> 'onboarding_task_id')));
    v_log := v_log || pulse_private.imp_entry('hiring_plans', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'hiring_plan', v_res -> 'row' ->> 'id');
  end loop;
  for x in select * from jsonb_array_elements(c -> 'reported_evidence') loop
    v_res := pulse_private.imp_put('pulse_evidence_notes', jsonb_build_object('key', x ->> 'id'),
      jsonb_build_object('claim', x ->> 'claim', 'status', x ->> 'status', 'source_note', x ->> 'source_note',
        'verification_needed', x ->> 'verification_needed'), jsonb_build_object('public_use_allowed', false));
    v_log := v_log || pulse_private.imp_entry('evidence_notes', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'evidence_note', v_res -> 'row' ->> 'id');
  end loop;

  -- -------------------------------------------------------------- pipelines, channels
  for x in select * from jsonb_array_elements(c -> 'pipelines') loop
    v_txt := case x ->> 'id' when 'PIPE-004' then 'partner' when 'PIPE-007' then 'partner'
                             when 'PIPE-005' then 'delivery' when 'PIPE-006' then 'delivery' else 'deal' end;
    v_res := pulse_private.imp_put('pulse_pipeline_defs', jsonb_build_object('key', x ->> 'id'),
      jsonb_build_object('name', x ->> 'name', 'business_id', x ->> 'business_id', 'owner_person_id', v_pp ->> (x ->> 'owner'),
        'primary_offer_id', x ->> 'primary_offer_id', 'record_type', v_txt,
        'deal_pipeline', case x ->> 'id' when 'PIPE-001' then 'acquisition' when 'PIPE-002' then 'recruiting'
                                         when 'PIPE-003' then 'agency' when 'PIPE-004' then 'partner' when 'PIPE-007' then 'partner' end,
        'stages', (select jsonb_agg(jsonb_build_object('id', st ->> 'id', 'name', st ->> 'name', 'order', (st ->> 'order')::int,
                     'maps_to', pulse_private.imp_stage(v_txt, st ->> 'name')) order by (st ->> 'order')::int)
                     from jsonb_array_elements(x -> 'stages') st),
        'visibility', case when x ->> 'visibility' = 'founders_only' then 'founder' else 'team' end));
    v_log := v_log || pulse_private.imp_entry('pipelines', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'pipeline', v_res -> 'row' ->> 'id', x ->> 'visibility' = 'founders_only');
  end loop;
  for x in select * from jsonb_array_elements(c -> 'acquisition_channels') loop
    v_res := pulse_private.imp_put('pulse_channels', jsonb_build_object('key', x ->> 'id'),
      jsonb_build_object('business_id', x ->> 'business_id', 'name', x ->> 'name', 'channel', x ->> 'channel',
        'offer_id', x ->> 'offer_id', 'cadence', x ->> 'cadence', 'owner_person_id', v_pp ->> (x ->> 'owner'),
        'owner_reference', case when v_pp ? (x ->> 'owner') then null else x ->> 'owner' end, 'status', x ->> 'status'));
    v_log := v_log || pulse_private.imp_entry('channels', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'channel', v_res -> 'row' ->> 'id');
  end loop;

  -- -------------------------------------------------------------- routines (cadence)
  for x in select * from jsonb_array_elements(c -> 'recurring_work') loop
    v_txt := x ->> 'schedule_hint';
    v_res := pulse_private.imp_put('pulse_cadence', jsonb_build_object('title', coalesce(v_cad_map ->> (x ->> 'id'), x ->> 'name')),
      jsonb_build_object('interval', split_part(v_txt, ' ', 1),
        'weekday', case when v_txt ~* '^weekly ' then initcap(split_part(v_txt, ' ', 2)) end,
        'owner_person_id', v_pp ->> (x ->> 'owner'), 'description', x ->> 'agenda', 'business_id', x ->> 'business_id',
        'schedule_hint', v_txt, 'status', x ->> 'status'),
      jsonb_build_object('calendar_sync_enabled', false));
    v_log := v_log || pulse_private.imp_entry('routines', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'cadence', v_res -> 'row' ->> 'id');
  end loop;

  -- -------------------------------------------------------------- fulfilment SOPs -> onboarding checklists
  for x in select * from jsonb_array_elements(c -> 'fulfillment_templates') loop
    v_txt := case (select p.role::text from public.pulse_people p where p.name = x ->> 'owner')
               when 'member_success' then 'success' when 'founder' then case when x ->> 'owner' = 'Olivia' then 'finance' else 'founder' end
               else (select p.role::text from public.pulse_people p where p.name = x ->> 'owner') end;
    v_res := pulse_private.imp_put('pulse_delivery_templates', jsonb_build_object('offer_id', x ->> 'offer_id'),
      jsonb_build_object('name', x ->> 'name',
        'steps', (select jsonb_agg(jsonb_build_object('title', st, 'owner', coalesce(v_txt, 'offer_owner'))) from jsonb_array_elements_text(x -> 'steps') st)));
    v_log := v_log || pulse_private.imp_entry('sop_checklists', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'delivery_template', x ->> 'offer_id');
  end loop;

  -- -------------------------------------------------------------- KPI targets (plan values; actuals stay unknown)
  for x in select * from jsonb_array_elements(coalesce(c -> 'kpis', '[]') || coalesce(pv -> 'private_kpis', '[]')) loop
    for y in select * from jsonb_array_elements(x -> 'targets') loop
      v_res := pulse_private.imp_put('pulse_kpi_targets',
        jsonb_build_object('metric_key', v_kpi_map ->> (x ->> 'id'), 'period', y ->> 'month'),
        jsonb_build_object('label', x ->> 'name',
          'unit', case lower(x ->> 'unit') when 'usd' then 'usd' when 'ratio' then 'ratio' else 'count' end,
          'business_id', x ->> 'business_id', 'target', y -> 'target', 'owner_person_id', v_pp ->> (x ->> 'owner'),
          'cadence', x ->> 'period_kind', 'definition', x ->> 'definition'),
        case when x ->> 'visibility' = 'founders_only' then '{"visibility":"founder"}'::jsonb else '{}'::jsonb end,
        jsonb_build_object('source', 'PULSE pack (plan)', 'visibility', case when x ->> 'visibility' = 'founders_only' then 'founder' else 'team' end));
      v_log := v_log || pulse_private.imp_entry(case when x ->> 'visibility' = 'founders_only' then 'founder_only_kpis' else 'kpi_targets' end,
                                                (x ->> 'id') || '@' || (y ->> 'month'), v_res);
    end loop;
    perform pulse_private.imp_key(src, x ->> 'id', 'kpi', v_kpi_map ->> (x ->> 'id'), x ->> 'visibility' = 'founders_only');
  end loop;

  -- -------------------------------------------------------------- alert rules (all off)
  for x in select * from jsonb_array_elements(c -> 'notification_rules') loop
    v_res := pulse_private.imp_put('pulse_alert_rules', jsonb_build_object('key', x ->> 'id'),
      jsonb_build_object('name', x ->> 'name', 'trigger_kind', x ->> 'trigger', 'recipient_person_id', v_pp ->> (x ->> 'recipient_role_reference'),
        'recipient_reference', case when v_pp ? (x ->> 'recipient_role_reference') then null else x ->> 'recipient_role_reference' end,
        'action', x ->> 'action', 'timing', x ->> 'timing', 'channel', x ->> 'channel'),
      jsonb_build_object('enabled', false, 'external_actions_allowed', false));
    v_log := v_log || pulse_private.imp_entry('alert_rules', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'alert_rule', v_res -> 'row' ->> 'id');
  end loop;

  -- -------------------------------------------------------------- content ideas (ideas only; publishing off)
  for x in select * from jsonb_array_elements(c -> 'content_ideas') loop
    select entity_id into v_id from public.pulse_import_keys where source = src and external_id = x ->> 'id';
    v_res := pulse_private.imp_put('pulse_content_items', case when v_id is null then '{}'::jsonb else jsonb_build_object('id', v_id) end,
      jsonb_build_object('title', x ->> 'title', 'channel', case when x ->> 'format' ~* 'youtube' then 'youtube' else 'other' end,
        'format', x ->> 'format', 'pillar', x ->> 'content_pillar', 'business_id', 'BRAND',
        'owner_person_id', v_pp ->> (x ->> 'assigned_owner'), 'planned_for', x ->> 'proposed_publish_date', 'cta', x ->> 'cta_offer_id',
        'notes', concat_ws(' · ', 'Purpose: ' || (x ->> 'purpose'), 'Editor: ' || (x ->> 'editor_owner'), 'Pack idea ' || (x ->> 'id') || '; publishing disabled until approved')),
      '{}', jsonb_build_object('status', 'idea'));
    v_log := v_log || pulse_private.imp_entry('content_ideas', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'content_item', v_res -> 'row' ->> 'id');
  end loop;

  -- -------------------------------------------------------------- event plan (idea; nothing booked)
  for x in select * from jsonb_array_elements(c -> 'event_plans') loop
    select entity_id into v_id from public.pulse_import_keys where source = src and external_id = x ->> 'id';
    v_res := pulse_private.imp_put('pulse_events', case when v_id is null then '{}'::jsonb else jsonb_build_object('id', v_id) end,
      jsonb_build_object('name', x ->> 'name', 'business_id', x ->> 'business_id', 'format', 'dinner',
        'owner_person_id', v_pp ->> (x ->> 'owner'), 'host_person_id', v_pp ->> (x ->> 'host'), 'rsvp_target', x -> 'rsvp_target',
        'purpose', format('%s. Proposed date %s (not booked; budget approval and go/no-go required).', x ->> 'format', x ->> 'proposed_date')),
      '{}', jsonb_build_object('status', 'idea'));
    v_log := v_log || pulse_private.imp_entry('events', x ->> 'id', v_res);
    v_id := v_res -> 'row' ->> 'id';
    perform pulse_private.imp_key(src, x ->> 'id', 'event', v_id);
    for v_txt in select * from jsonb_array_elements_text(coalesce(x -> 'task_ids', '[]')) loop
      v_res := pulse_private.imp_put('pulse_tasks', jsonb_build_object('key', v_txt), jsonb_build_object('event_id', v_id));
      v_log := v_log || pulse_private.imp_entry('event_task_links', (x ->> 'id') || ':' || v_txt, v_res);
    end loop;
  end loop;

  -- -------------------------------------------------------------- integrations (inventory only; nothing connected)
  for x in select * from jsonb_array_elements(c -> 'integrations') loop
    if not exists (select 1 from public.pulse_integrations where provider = x ->> 'provider') then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind', 'integration_not_found', 'id', x ->> 'id', 'detail', x ->> 'provider'));
      continue;
    end if;
    v_res := pulse_private.imp_put('pulse_integrations', jsonb_build_object('provider', x ->> 'provider'),
      jsonb_build_object('owner_person_id', v_pp ->> (x ->> 'owner'), 'state', x ->> 'state', 'mode', x ->> 'mode'));
    v_log := v_log || pulse_private.imp_entry('integrations', x ->> 'id', v_res);
    perform pulse_private.imp_key(src, x ->> 'id', 'integration', x ->> 'provider');
  end loop;

  -- ============================================================== founder-only records
  if pv <> '{}'::jsonb then
    for x in select * from jsonb_array_elements(coalesce(pv -> 'partner_prospects', '[]')) loop
      select entity_id into v_id from public.pulse_import_keys where source = src and external_id = x ->> 'id';
      v_res := pulse_private.imp_put('pulse_partners', case when v_id is null then '{}'::jsonb else jsonb_build_object('id', v_id) end,
        jsonb_build_object('name', x ->> 'name', 'business_id', x ->> 'business_id', 'owner_person_id', v_pp ->> (x ->> 'owner'),
          'notes', concat_ws(E'\n', x ->> 'opportunity_type', 'Unverified: ' || (x ->> 'context_unverified'), 'Next step: ' || (x ->> 'next_step'),
                             'Pack status: ' || (x ->> 'status') || '. No agreement signed; not a deal or a financial asset.')),
        jsonb_build_object('restricted', true),
        jsonb_build_object('kind', case when x ->> 'opportunity_type' ~* 'brokerage recruiting' then 'brokerage' else 'other' end,
          'status', case when x ->> 'status' ~* 'blocked' then 'paused' else 'prospect' end,
          'agreement_status', 'none', 'fit', '{}'::jsonb, 'agents_verified', false));
      v_log := v_log || pulse_private.imp_entry('founder_only_partner_prospects', x ->> 'id', v_res);
      perform pulse_private.imp_key(src, x ->> 'id', 'partner', v_res -> 'row' ->> 'id', true);
    end loop;

    for x in select * from jsonb_array_elements(coalesce(pv -> 'partner_commercial_templates', '[]')) loop
      v_res := pulse_private.imp_put('pulse_commercial_models', jsonb_build_object('key', x ->> 'id'),
        jsonb_build_object('name', x ->> 'name', 'status', x ->> 'status', 'terms', x - 'id' - 'name' - 'status'),
        jsonb_build_object('activation_allowed', false));
      v_log := v_log || pulse_private.imp_entry('founder_only_commercial_models', x ->> 'id', v_res);
      perform pulse_private.imp_key(src, x ->> 'id', 'commercial_model', v_res -> 'row' ->> 'id', true);
    end loop;

    if pv ? 'long_term_goal' then
      x := pv -> 'long_term_goal';
      v_res := pulse_private.imp_put('pulse_goals', jsonb_build_object('key', 'LONG-TERM-01'),
        jsonb_build_object('name', format('$%sM monthly recurring revenue', trim_scale((x ->> 'monthly_recurring_revenue_usd')::numeric / 1000000)), 'kind', 'aspiration', 'status', x ->> 'classification',
          'target_mrr_usd', x -> 'monthly_recurring_revenue_usd', 'owner_person_id', v_pp ->> 'Mitch', 'business_id', 'SHARED',
          'success_measure', 'Ambition, not a forecast. No date set.',
          'notes', format('Illustrative only: about %s Agency-only accounts at $1,497/month.', x ->> 'illustrative_agency_only_accounts_at_1497')),
        jsonb_build_object('visibility', 'founder'));
      v_log := v_log || pulse_private.imp_entry('founder_only_goals', 'long_term_goal', v_res);
      perform pulse_private.imp_key(src, 'long_term_goal', 'goal', v_res -> 'row' ->> 'id', true);
    end if;

    -- Forecast: the live base scenario must match the pack; the pack's own outputs are kept as an immutable baseline.
    select * into v_base from public.pulse_scenarios where kind = 'base' order by created_at limit 1;
    if v_base.id is null then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object('kind', 'forecast_no_base_scenario', 'id', 'forecast', 'detail', 'No base scenario to compare'));
    else
      v_checks := v_checks || jsonb_build_object('forecast_driver_differences', coalesce((
        select jsonb_agg(jsonb_build_object('period', m ->> 'period', 'field', k.key, 'live', bm -> k.key, 'pack', k.value))
          from jsonb_array_elements(pv -> 'forecast' -> 'months') m
          left join lateral (select b from jsonb_array_elements(v_base.months) b where b ->> 'period' = m ->> 'period') bb(bm) on true
          cross join lateral jsonb_each(m) k
         where k.key not like 'expected_%' and k.key <> 'period' and (bm -> k.key) is distinct from k.value), '[]'::jsonb),
        'forecast_assumption_differences', coalesce((
        select jsonb_agg(jsonb_build_object('field', k.key, 'live', v_base.assumptions -> k.key, 'pack', k.value))
          from jsonb_each(pv -> 'forecast' -> 'assumptions') k where (v_base.assumptions -> k.key) is distinct from k.value), '[]'::jsonb));
      if not exists (select 1 from public.pulse_scenario_snapshots where scenario_id = v_base.id and calc_version = 'pack-provided') then
        insert into public.pulse_scenario_snapshots(scenario_id, label, calc_version, inputs, outputs)
        values (v_base.id, 'Plan baseline from the PULSE data pack (as of ' || coalesce(pv ->> 'as_of', '?') || ')', 'pack-provided',
          jsonb_build_object('assumptions', pv -> 'forecast' -> 'assumptions',
            'months', (select jsonb_agg(m - array(select k from jsonb_object_keys(m) k where k like 'expected_%')) from jsonb_array_elements(pv -> 'forecast' -> 'months') m)),
          jsonb_build_object('label', 'PLAN, not actuals', 'q1_summary', pv -> 'q1_summary',
            'months', (select jsonb_agg(jsonb_build_object('period', m ->> 'period') || (select jsonb_object_agg(k, m -> k) from jsonb_object_keys(m) k where k like 'expected_%'))
                         from jsonb_array_elements(pv -> 'forecast' -> 'months') m)));
        v_log := v_log || jsonb_build_array(jsonb_build_object('e', 'founder_only_forecast_baseline', 'x', 'forecast', 'o', 'inserted', 'c', '[]'::jsonb));
      else
        v_log := v_log || jsonb_build_array(jsonb_build_object('e', 'founder_only_forecast_baseline', 'x', 'forecast', 'o', 'unchanged', 'c', '[]'::jsonb));
      end if;
      perform pulse_private.imp_key(src, 'forecast', 'scenario', v_base.id::text, true);
    end if;
  end if;

  -- ============================================================== checks and summary
  v_checks := v_checks || jsonb_build_object(
    'founder_only_tasks', (select count(*) from public.pulse_tasks where restricted),
    'core_tasks_waiting_on_founder_only_tasks', (select count(distinct d.task_id) from public.pulse_task_dependencies d
        join public.pulse_tasks b on b.id = d.depends_on_id join public.pulse_tasks t on t.id = d.task_id where b.restricted and not t.restricted),
    'founder_only_partners', (select count(*) from public.pulse_partners where restricted),
    'automation_switched_on', (select count(*) from public.pulse_alert_rules where enabled)
        + (select count(*) from public.pulse_pipeline_defs where automation_enabled)
        + (select count(*) from public.pulse_cadence where calendar_sync_enabled),
    'integrations_connected', (select count(*) from public.pulse_integrations where state <> 'not_connected'),
    'sandbox_records_imported', 0,
    'pack_counts', jsonb_build_object(
      'businesses', jsonb_array_length(c -> 'businesses'), 'team_directory', jsonb_array_length(c -> 'team_directory'),
      'role_templates', jsonb_array_length(c -> 'role_templates'), 'offers', jsonb_array_length(c -> 'offers'),
      'pipelines', jsonb_array_length(c -> 'pipelines'), 'channels', jsonb_array_length(c -> 'acquisition_channels'),
      'ascension_rules', jsonb_array_length(c -> 'ascension_rules'), 'projects', jsonb_array_length(c -> 'projects'),
      'milestones', jsonb_array_length(c -> 'milestones'), 'core_tasks', jsonb_array_length(c -> 'tasks'),
      'founder_only_tasks', jsonb_array_length(coalesce(pv -> 'private_tasks', '[]')), 'routines', jsonb_array_length(c -> 'recurring_work'),
      'sops', jsonb_array_length(c -> 'fulfillment_templates'), 'kpis', jsonb_array_length(c -> 'kpis'),
      'founder_only_kpis', jsonb_array_length(coalesce(pv -> 'private_kpis', '[]')), 'alert_rules', jsonb_array_length(c -> 'notification_rules'),
      'content_ideas', jsonb_array_length(c -> 'content_ideas'), 'event_plans', jsonb_array_length(c -> 'event_plans'),
      'integrations', jsonb_array_length(c -> 'integrations'), 'goals', jsonb_array_length(c -> 'strategic_goals'),
      'hiring_plans', jsonb_array_length(c -> 'hiring_plans'), 'evidence', jsonb_array_length(c -> 'reported_evidence'),
      'partner_prospects', jsonb_array_length(coalesce(pv -> 'partner_prospects', '[]')),
      'commercial_models', jsonb_array_length(coalesce(pv -> 'partner_commercial_templates', '[]')),
      'actual_clients', jsonb_array_length(coalesce(c -> 'actual_clients', '[]')), 'actual_deals', jsonb_array_length(coalesce(c -> 'actual_deals', '[]')),
      'actual_transactions', jsonb_array_length(coalesce(c -> 'actual_transactions', '[]')) + jsonb_array_length(coalesce(pv -> 'actual_transactions', '[]'))));

  select jsonb_object_agg(e, jsonb_build_object('inserted', ins, 'updated', upd, 'unchanged', unch, 'conflicts', coalesce(conf, '[]'::jsonb), 'updates', coalesce(chg, '[]'::jsonb)))
    into v_summary
    from (select l ->> 'e' as e,
                 count(*) filter (where l ->> 'o' = 'inserted') as ins,
                 count(*) filter (where l ->> 'o' = 'updated') as upd,
                 count(*) filter (where l ->> 'o' = 'unchanged') as unch,
                 jsonb_agg(jsonb_build_object('id', l ->> 'x', 'diffs', l -> 'c')) filter (where jsonb_array_length(l -> 'c') > 0) as conf,
                 jsonb_agg(jsonb_build_object('id', l ->> 'x', 'fields', l -> 'ch')) filter (where l ->> 'o' = 'updated') as chg
            from jsonb_array_elements(v_log) l group by 1) s;

  return jsonb_build_object('source', src, 'as_of', c ->> 'as_of', 'entities', v_summary, 'issues', v_issues, 'checks', v_checks);
end $$;

-- Preview runs the whole import inside a sub-transaction and rolls it back; apply keeps it. Both are logged.
create or replace function pulse_private.import_pack(p_core jsonb, p_private jsonb, p_apply boolean)
returns jsonb language plpgsql set search_path = '' as $$
declare v_rep jsonb;
begin
  begin
    v_rep := pulse_private.import_pack_run(p_core, p_private);
    if not p_apply then raise exception using errcode = 'P0D01', message = 'pulse import preview'; end if;
  exception when sqlstate 'P0D01' then null;
  end;
  insert into public.pulse_import_runs(source, mode, report)
  values (coalesce(p_core ->> 'schema_version', '?'), case when p_apply then 'apply' else 'preview' end, v_rep);
  return v_rep || jsonb_build_object('mode', case when p_apply then 'apply' else 'preview' end);
end $$;

revoke execute on function pulse_private.imp_put(text, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function pulse_private.imp_entry(text, text, jsonb) from public, anon, authenticated;
revoke execute on function pulse_private.imp_key(text, text, text, text, boolean) from public, anon, authenticated;
revoke execute on function pulse_private.imp_stage(text, text) from public, anon, authenticated;
revoke execute on function pulse_private.import_pack_run(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function pulse_private.import_pack(jsonb, jsonb, boolean) from public, anon, authenticated;
