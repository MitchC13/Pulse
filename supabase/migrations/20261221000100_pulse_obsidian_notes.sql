-- PULSE: Obsidian notes a founder chose by hand.
--
-- NOT APPLIED. Written for review only; the app's switches (src/lib/obsidian-save.ts) stay off until
-- the founders approve this and it has been applied. Needs Postgres 13+ (normalize, IS NFKC NORMALIZED
-- and sha256 are built in; no extension) and a UTF8 database.
--
-- One-way and manual: a founder picks individual .md files, reviews them, confirms, and only then are
-- they saved here. Nothing reads the vault, nothing syncs, nothing is sent anywhere else.
--
-- Who can read: founders signed in with two-factor (pulse_private.is_founder_mfa()). Nobody can write
-- to the table directly; saving and removing go through the two functions below, which check the same
-- thing again.
--
-- Same name: one rule everywhere, lower(normalize(name, NFKC)), kept in name_key. At most one live
-- note per name_key (unique index). Same name and same text: "already saved", nothing written. Same
-- name, different text: the whole save is refused; nothing is overwritten. Two saves at the same time
-- can't both pass: the unique index stops the second, and its whole transaction rolls back.
--
-- Removing: the note's text and title are wiped at once (not just hidden). The name, hash, who and
-- when stay so founders can see what was removed.

create table if not exists public.pulse_obsidian_notes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 4 and 200 and name ~* '\.md$'),
  name_key text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  title text not null check (char_length(title) <= 200),
  markdown text not null check (octet_length(markdown) <= 256000),
  bytes int not null check (bytes between 0 and 256000),
  uploaded_by uuid not null references public.pulse_people(id),
  uploaded_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.pulse_people(id),
  check (name_key = lower(normalize(name, NFKC))),
  check ((removed_at is null) = (removed_by is null)),
  -- A removed note keeps no text.
  check (removed_at is null or (markdown = '' and title = ''))
);

create unique index if not exists pulse_obsidian_notes_live_name_idx
  on public.pulse_obsidian_notes(name_key) where removed_at is null;

-- ================================================================ access

alter table public.pulse_obsidian_notes enable row level security;
alter table public.pulse_obsidian_notes force row level security;

revoke all on public.pulse_obsidian_notes from public, anon, authenticated;
grant select on public.pulse_obsidian_notes to authenticated;
drop policy if exists founders_read on public.pulse_obsidian_notes;
create policy founders_read on public.pulse_obsidian_notes for select to authenticated
  using (pulse_private.is_founder_mfa());
-- No insert, update or delete policy and no grant: writes only through the functions below.

-- ================================================================ saving

-- p_notes: [{ name, sha256, title, markdown }]. p_apply = false checks only (rolled back); true saves.
-- Returns { mode, added: [name], already_saved: [name] }. Any problem raises and nothing is saved.
-- Error messages name at most the file name, never the note's text.
create or replace function public.pulse_obsidian_save(p_notes jsonb, p_apply boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
  v_note jsonb;
  v_name text;
  v_key text;
  v_md text;
  v_sha text;
  v_title text;
  v_total bigint := 0;
  v_existing text;
  v_added jsonb := '[]'::jsonb;
  v_same jsonb := '[]'::jsonb;
  v_report jsonb;
begin
  if v_me is null or not pulse_private.is_founder_mfa() then
    raise exception 'Founder access with two-factor verification is required to save notes' using errcode = '42501';
  end if;
  if jsonb_typeof(p_notes) is distinct from 'array' or jsonb_array_length(p_notes) not between 1 and 25 then
    raise exception 'Send between 1 and 25 notes' using errcode = '22023';
  end if;

  begin
    create temp table if not exists obsidian_batch(name_key text primary key) on commit drop;
    truncate pg_temp.obsidian_batch;

    for v_note in select value from jsonb_array_elements(p_notes) loop
      if jsonb_typeof(v_note) is distinct from 'object'
         or jsonb_typeof(v_note->'name') is distinct from 'string'
         or jsonb_typeof(v_note->'markdown') is distinct from 'string'
         or jsonb_typeof(v_note->'sha256') is distinct from 'string'
         or jsonb_typeof(v_note->'title') is distinct from 'string' then
        raise exception 'A note could not be read' using errcode = '22023';
      end if;
      v_name := v_note->>'name';
      v_md := v_note->>'markdown';
      v_title := v_note->>'title';

      -- Same name rules as the app (nameProblem): a file name, no folders, no hidden characters.
      if char_length(v_name) not between 4 and 200 or v_name !~* '\.md$' or v_name ~ '[/\\]'
         or v_name <> btrim(v_name)
         or v_name ~ '[[:cntrl:]\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb\ue000-\uf8ff]' then
        raise exception 'A file name is not allowed' using errcode = '22023';
      end if;
      v_key := lower(normalize(v_name, NFKC));
      if not (v_key is nfkc normalized) then
        raise exception 'A file name uses characters that can''t be compared reliably' using errcode = '22023';
      end if;

      if octet_length(v_md) > 256000 then raise exception 'A note is over the size limit' using errcode = '22023'; end if;
      v_total := v_total + octet_length(v_md);
      if v_total > 2000000 then raise exception 'The upload is over the size limit' using errcode = '22023'; end if;
      if btrim(v_md, E' \n\t') = '' then raise exception 'A note is empty' using errcode = '22023'; end if;
      if v_md ~ E'\r' or v_md ~ E'^\ufeff' then raise exception 'A note was not checked before upload' using errcode = '22023'; end if;
      if char_length(v_title) > 200 then raise exception 'A note title is too long' using errcode = '22023'; end if;

      -- The hash is recomputed here; a mismatch means the text isn't what was reviewed.
      v_sha := encode(sha256(convert_to(v_md, 'UTF8')), 'hex');
      if v_sha <> (v_note->>'sha256') then
        raise exception 'A note changed after it was checked' using errcode = '22023';
      end if;

      -- Two notes in this upload with the same name: refuse, no winner.
      begin
        insert into pg_temp.obsidian_batch(name_key) values (v_key);
      exception when unique_violation then
        raise exception 'Two notes in this upload have the same name: %', v_name using errcode = '22023';
      end;

      select sha256 into v_existing from public.pulse_obsidian_notes
       where name_key = v_key and removed_at is null for update;
      if found then
        if v_existing = v_sha then
          v_same := v_same || to_jsonb(v_name);
          continue;
        end if;
        raise exception 'A different note named % is already saved. Remove it first to replace it.', v_name using errcode = '23505';
      end if;

      -- No ON CONFLICT: a save racing this one makes this insert fail and the whole save roll back.
      insert into public.pulse_obsidian_notes(name, name_key, sha256, title, markdown, bytes, uploaded_by)
      values (v_name, v_key, v_sha, v_title, v_md, octet_length(v_md), v_me);
      v_added := v_added || to_jsonb(v_name);
    end loop;

    v_report := jsonb_build_object('mode', case when p_apply then 'apply' else 'preview' end, 'added', v_added, 'already_saved', v_same);
    if not p_apply then
      raise exception 'preview' using errcode = 'P0D02';
    end if;
  exception when sqlstate 'P0D02' then
    null;  -- check only: everything above is rolled back; the report is kept
  end;
  return v_report;
end $$;

revoke execute on function public.pulse_obsidian_save(jsonb, boolean) from public, anon;
grant execute on function public.pulse_obsidian_save(jsonb, boolean) to authenticated;

-- ================================================================ removing

-- p_sha256 must match, so a founder removes exactly the note they were looking at.
create or replace function public.pulse_obsidian_remove(p_id uuid, p_sha256 text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := pulse_private.current_person_id();
begin
  if v_me is null or not pulse_private.is_founder_mfa() then
    raise exception 'Founder access with two-factor verification is required to remove notes' using errcode = '42501';
  end if;
  update public.pulse_obsidian_notes
     set removed_at = now(), removed_by = v_me, markdown = '', title = ''
   where id = p_id and sha256 = p_sha256 and removed_at is null;
  if not found then
    raise exception 'That note was already removed or has changed' using errcode = 'P0002';
  end if;
end $$;

revoke execute on function public.pulse_obsidian_remove(uuid, text) from public, anon;
grant execute on function public.pulse_obsidian_remove(uuid, text) to authenticated;
